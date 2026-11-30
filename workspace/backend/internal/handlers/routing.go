package handlers

import (
	"encoding/json"
	"errors"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/woowonjae1/52hzAgents/workspace/backend/internal/config"
	"github.com/woowonjae1/52hzAgents/workspace/backend/internal/db"
	"github.com/woowonjae1/52hzAgents/workspace/backend/internal/hub"
	"github.com/woowonjae1/52hzAgents/workspace/backend/internal/models"
	"gorm.io/gorm"
)

const noResponseAgent = "__no_response__"

var (
	errSessionRevoked = errors.New("session_revoked")
	mentionPattern    = regexp.MustCompile(`(?:^|[^\w@])@([a-zA-Z0-9_-]+)`)
	rrMutex           sync.Mutex
	rrIndexMap        = make(map[string]int) // channelID -> last routed index
)

// RelaySystemAlert posts a lightweight system notice into a channel without waking agents.
func RelaySystemAlert(workspaceID, target, alertContent string) {
	if db.DB == nil {
		return
	}
	nowUnixMs := time.Now().UnixNano() / int64(time.Millisecond)
	eventID := uuid.New().String()

	payload := map[string]interface{}{
		"content":      alertContent,
		"sender_name":  "System",
		"sender_type":  "system",
		"message_type": "status",
	}
	metadata := map[string]interface{}{
		"target_agents": []string{noResponseAgent},
	}

	payloadBytes, _ := json.Marshal(payload)
	metadataBytes, _ := json.Marshal(metadata)

	rec := models.EventRecord{
		ID:         eventID,
		NetworkID:  workspaceID,
		Type:       "workspace.message.posted",
		Source:     "system:workspace",
		Target:     target,
		Payload:    payloadBytes,
		Metadata:   metadataBytes,
		Timestamp:  nowUnixMs,
		Visibility: "channel",
	}
	if err := db.DB.Create(&rec).Error; err != nil {
		return
	}
	if hub.GlobalHub != nil {
		fullEventBytes, _ := json.Marshal(map[string]interface{}{
			"id":         rec.ID,
			"event_id":   rec.ID,
			"network":    rec.NetworkID,
			"type":       rec.Type,
			"source":     rec.Source,
			"target":     rec.Target,
			"payload":    payload,
			"metadata":   metadata,
			"timestamp":  rec.Timestamp,
			"visibility": rec.Visibility,
			"status":     "confirmed",
		})
		hub.GlobalHub.Broadcast(hub.BroadcastMsg{
			WorkspaceID: workspaceID,
			ChannelName: target,
			Payload:     string(fullEventBytes),
		})
	}
}

func routeMessage(tx *gorm.DB, workspaceID string, channel *models.Channel, req *SendEventRequest) (targets []string, routed bool, err error) {
	if req.Type != "workspace.message.posted" || channel == nil {
		return nil, false, nil
	}
	if _, explicit := req.Metadata["target_agents"]; explicit {
		return nil, false, nil
	}

	database := tx
	if database == nil {
		database = db.DB
	}

	if isAgentSource(req.Source) {
		if err := validateMessageSession(workspaceID, req.Source, req.Metadata); err != nil {
			return nil, false, err
		}
	}

	if messageType(req.Payload) != "chat" {
		return nil, false, nil
	}
	if !isHumanSource(req.Source) && !isAgentSource(req.Source) {
		return nil, false, nil
	}

	var wsMembers []models.WorkspaceMember
	database.Where("workspace_id = ?", workspaceID).Find(&wsMembers)
	allWorkspaceAgents := make([]string, 0, len(wsMembers))
	for _, m := range wsMembers {
		if m.AgentName != "" && m.AgentName != noResponseAgent {
			allWorkspaceAgents = append(allWorkspaceAgents, m.AgentName)
		}
	}

	var memberships []models.ChannelMember
	if err := database.Where("channel_id = ?", channel.ID).Order("agent_name ASC").Find(&memberships).Error; err != nil {
		return []string{noResponseAgent}, true, nil
	}
	participants := make([]string, 0, len(memberships))
	for _, member := range memberships {
		if member.AgentName != noResponseAgent {
			participants = append(participants, member.AgentName)
		}
	}

	if len(participants) == 0 && len(allWorkspaceAgents) == 1 {
		participants = allWorkspaceAgents
	}

	availableCandidates := allWorkspaceAgents
	if len(availableCandidates) == 0 {
		availableCandidates = participants
	}

	content, _ := req.Payload["content"].(string)
	mentions := mentionedAgents(content, req.Payload, availableCandidates)
	online := onlineParticipants(database, workspaceID, availableCandidates)

	// Direct Decision Response routing back to the asking agent.
	if isHumanSource(req.Source) && req.Metadata != nil {
		if decResp, ok := req.Metadata["decision_response"].(map[string]interface{}); ok {
			if sourceMsgID, ok := decResp["source_message_id"].(string); ok && sourceMsgID != "" {
				var sourceEvent models.EventRecord
				if err := database.Where("network_id = ? AND id = ?", workspaceID, sourceMsgID).First(&sourceEvent).Error; err == nil {
					targetAgent := agentNameFromSource(sourceEvent.Source)
					if targetAgent != "" && targetAgent != noResponseAgent {
						var cm models.ChannelMember
						if err := database.Where("channel_id = ? AND agent_name = ?", channel.ID, targetAgent).First(&cm).Error; err != nil {
							_ = database.Create(&models.ChannelMember{
								ChannelID: channel.ID,
								AgentName: targetAgent,
							}).Error
						}
						req.Metadata["is_decision_response"] = true
						return []string{targetAgent}, true, nil
					}
				}
			}
		}
	}

	mode := strings.ToLower(strings.TrimSpace(channel.OrchestrationMode))
	isMasterMode := mode == "master" && channel.MasterAgent != nil && strings.TrimSpace(*channel.MasterAgent) != ""

	if isAgentSource(req.Source) && !isMasterMode {
		if len(mentions) > 0 {
			sender := agentNameFromSource(req.Source)
			var nextTargets []string
			for _, m := range mentions {
				if !strings.EqualFold(m, sender) {
					nextTargets = append(nextTargets, m)
				}
			}
			if len(nextTargets) > 0 {
				for _, target := range nextTargets {
					var cm models.ChannelMember
					if err := database.Where("channel_id = ? AND agent_name = ?", channel.ID, target).First(&cm).Error; err != nil {
						_ = database.Create(&models.ChannelMember{
							ChannelID: channel.ID,
							AgentName: target,
						}).Error
					}
				}
				return nextTargets, true, nil
			}
		}
		return nil, false, nil
	}

	if len(participants) == 0 && len(mentions) == 0 {
		return []string{noResponseAgent}, true, nil
	}

	if len(mentions) > 0 && isHumanSource(req.Source) {
		targets = mentions[:1]
		for _, target := range targets {
			var cm models.ChannelMember
			if err := database.Where("channel_id = ? AND agent_name = ?", channel.ID, target).First(&cm).Error; err != nil {
				_ = database.Create(&models.ChannelMember{
					ChannelID: channel.ID,
					AgentName: target,
				}).Error
			}
		}
	} else if isMasterMode {
		targets = masterTargets(req.Source, *channel.MasterAgent, participants, mentions)
	} else {
		targets = fallbackTargets(channel.ID, req.Source, channel.MasterAgent, participants, online, mentions)
	}

	if len(targets) == 0 {
		targets = []string{noResponseAgent}
	}
	return targets, true, nil
}

func messageType(payload map[string]interface{}) string {
	if payload == nil {
		return "chat"
	}
	value, ok := payload["message_type"].(string)
	if !ok || strings.TrimSpace(value) == "" {
		return "chat"
	}
	return strings.ToLower(strings.TrimSpace(value))
}

func isHumanSource(source string) bool { return strings.HasPrefix(source, "human:") }
func isAgentSource(source string) bool {
	return strings.HasPrefix(source, "52hz:") || strings.HasPrefix(source, "52hzAgents:") || strings.HasPrefix(source, "agent:") || strings.HasPrefix(source, "openagents:")
}

func agentNameFromSource(source string) string {
	s := strings.TrimPrefix(source, "52hzAgents:")
	s = strings.TrimPrefix(s, "52hz:")
	s = strings.TrimPrefix(s, "agent:")
	return strings.TrimPrefix(s, "openagents:")
}

// AgentNameFromSource exports source prefix stripping for other backend packages.
func AgentNameFromSource(source string) string {
	return agentNameFromSource(source)
}

func validateMessageSession(workspaceID, source string, metadata map[string]interface{}) error {
	claimed, _ := metadata["session_id"].(string)
	if claimed == "" {
		return nil
	}
	var member models.WorkspaceMember
	if err := db.DB.Where("workspace_id = ? AND agent_name = ?", workspaceID, agentNameFromSource(source)).First(&member).Error; err != nil {
		return errSessionRevoked
	}
	if member.SessionID != nil && *member.SessionID != "" && *member.SessionID != claimed {
		return errSessionRevoked
	}
	return nil
}

func mentionedAgents(content string, payload map[string]interface{}, participants []string) []string {
	allowed := make(map[string]string, len(participants))
	for _, name := range participants {
		allowed[strings.ToLower(name)] = name
	}
	seen := map[string]bool{}
	mentions := make([]string, 0)
	add := func(name string) {
		canonical, ok := allowed[strings.ToLower(name)]
		if ok && !seen[canonical] {
			mentions = append(mentions, canonical)
			seen[canonical] = true
		}
	}
	if raw, ok := payload["mentions"].([]interface{}); ok {
		for _, value := range raw {
			if name, ok := value.(string); ok {
				add(name)
			}
		}
	}
	for _, match := range mentionPattern.FindAllStringSubmatch(content, -1) {
		add(match[1])
	}
	return mentions
}

func agentHeartbeatTimeout() time.Duration {
	if config.GlobalConfig != nil && config.GlobalConfig.AgentTimeoutSeconds > 0 {
		return time.Duration(config.GlobalConfig.AgentTimeoutSeconds) * time.Second
	}
	return 60 * time.Second
}

func onlineParticipants(database *gorm.DB, workspaceID string, participants []string) map[string]bool {
	if len(participants) == 0 {
		return nil
	}
	if database == nil {
		database = db.DB
	}
	var members []models.WorkspaceMember
	database.Where("workspace_id = ? AND agent_name IN ?", workspaceID, participants).Find(&members)
	now := time.Now().UTC()
	timeout := agentHeartbeatTimeout()
	online := map[string]bool{}
	for _, member := range members {
		if strings.HasPrefix(strings.ToLower(valueOrEmpty(member.AgentType)), "cloud:") {
			online[member.AgentName] = strings.EqualFold(member.Status, "online")
			continue
		}
		if strings.EqualFold(member.Status, "online") && member.LastHeartbeat != nil && now.Sub(member.LastHeartbeat.UTC()) <= timeout {
			online[member.AgentName] = true
		}
	}
	return online
}

func valueOrEmpty(value *string) string {
	if value == nil {
		return ""
	}
	return *value
}

func fallbackTargets(channelID string, source string, master *string, participants []string, online map[string]bool, mentions []string) []string {
	if len(mentions) > 0 {
		return mentions
	}
	sender := agentNameFromSource(source)

	var onlineCandidates []string
	for _, participant := range participants {
		if online[participant] && participant != sender {
			onlineCandidates = append(onlineCandidates, participant)
		}
	}

	if len(onlineCandidates) > 0 {
		rrMutex.Lock()
		lastIdx := rrIndexMap[channelID]
		nextIdx := (lastIdx + 1) % len(onlineCandidates)
		rrIndexMap[channelID] = nextIdx
		selected := onlineCandidates[nextIdx]
		rrMutex.Unlock()
		return []string{selected}
	}

	if master != nil && *master != "" && sender != *master {
		return []string{*master}
	}

	var allCandidates []string
	for _, participant := range participants {
		if participant != sender {
			allCandidates = append(allCandidates, participant)
		}
	}

	if len(allCandidates) > 0 {
		rrMutex.Lock()
		lastIdx := rrIndexMap[channelID]
		nextIdx := (lastIdx + 1) % len(allCandidates)
		rrIndexMap[channelID] = nextIdx
		selected := allCandidates[nextIdx]
		rrMutex.Unlock()
		return []string{selected}
	}

	return nil
}

func masterTargets(source, master string, participants, mentions []string) []string {
	if !isAgentSource(source) {
		if len(mentions) > 0 {
			return mentions
		}
		return []string{master}
	}
	sender := agentNameFromSource(source)
	if sender != master {
		return []string{master}
	}
	if len(mentions) > 0 {
		return mentions
	}
	return nil
}

func eventTargetsAgent(record models.EventRecord, agentName string) bool {
	var metadata map[string]interface{}
	if err := json.Unmarshal(record.Metadata, &metadata); err != nil {
		return false
	}
	rawTargets, hasTargets := metadata["target_agents"]
	if !hasTargets {
		return isHumanSource(record.Source)
	}
	targets, ok := rawTargets.([]interface{})
	if !ok {
		return false
	}
	for _, value := range targets {
		if name, ok := value.(string); ok && name == agentName {
			return true
		}
	}
	return false
}
