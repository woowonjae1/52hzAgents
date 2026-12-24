package handlers

import (
	"encoding/json"
	"errors"
	"strings"
	"sync"

	"github.com/gin-gonic/gin"
	"github.com/woowonjae1/52hzAgents/workspace/backend/internal/db"
	"github.com/woowonjae1/52hzAgents/workspace/backend/internal/models"
)

// A single user event owns the shared context and ordered, explicit assignments.
// Ordinary mentions and legacy mention_segments retain their original routing.
type assignmentPlan struct {
	Version int    `json:"version"`
	Context string `json:"context"`
	Items   []struct {
		Agent       string `json:"agent"`
		Instruction string `json:"instruction"`
	} `json:"items"`
}

var errAssignment = errors.New("assignments require distinct, online agents and non-empty instructions")

func readAssignments(metadata map[string]interface{}) (assignmentPlan, bool) {
	var plan assignmentPlan
	value, ok := metadata["assignments"]
	if !ok {
		return plan, false
	}
	data, err := json.Marshal(value)
	if err != nil || json.Unmarshal(data, &plan) != nil || plan.Version != 1 || len(plan.Items) < 2 {
		return plan, false
	}
	return plan, true
}

func assignmentTargets(req *SendEventRequest, online map[string]bool) ([]string, bool, error) {
	plan, ok := readAssignments(req.Metadata)
	if !ok || !isHumanSource(req.Source) || req.Metadata["parallel_batch"] != nil ||
		req.Metadata["decision_response"] != nil || req.Metadata["is_decision_response"] != nil {
		return nil, false, errAssignment
	}
	targets := make([]string, 0, len(plan.Items))
	seen := make(map[string]bool)
	for _, item := range plan.Items {
		if !online[item.Agent] || seen[item.Agent] || strings.TrimSpace(item.Instruction) == "" {
			return nil, false, errAssignment
		}
		seen[item.Agent] = true
		targets = append(targets, item.Agent)
	}
	return targets, true, nil
}

// Project the shared transcript into the exact prompt delivered to one connector.
// A queued wake must use the same projection as the initial targeted poll.
func scopeAssignment(payload, metadata map[string]interface{}, agent string) {
	plan, ok := readAssignments(metadata)
	if !ok {
		return
	}
	for _, item := range plan.Items {
		if item.Agent != agent {
			continue
		}
		payload["content"] = strings.TrimSpace(plan.Context + "\n\n" + item.Instruction)
		payload["mentions"] = []string{agent}
		metadata["assignment_agent"] = agent
		delete(metadata, "assignments")
		return
	}
}

// Git snapshots and queue decisions run after the event transaction. A connector
// polling during that interval must wait for the committed target list.
var dispatchingAssignments sync.Map // event ID -> chan struct{}

func prepareAssignments(req *SendEventRequest, id string) func() {
	if _, split := req.Metadata["assignments"]; !split {
		return func() {}
	}
	req.Metadata["task_id"] = id
	req.Metadata["dispatch_pending"] = true
	ready := make(chan struct{})
	dispatchingAssignments.Store(id, ready)
	return func() {
		close(ready)
		dispatchingAssignments.Delete(id)
	}
}

func publishTurnMetadata(workspaceID string, req *SendEventRequest, id string) error {
	recordTurnChanges(workspaceID, req, id)
	delete(req.Metadata, "dispatch_pending")
	data, err := json.Marshal(req.Metadata)
	if err != nil {
		return err
	}
	return db.DB.Model(&models.EventRecord{}).Where("id = ?", id).Update("metadata", data).Error
}

func targetedEvent(record models.EventRecord, agent string) gin.H {
	event := eventResponse(record)
	if event["metadata"].(map[string]interface{})["dispatch_pending"] == true {
		if ready, ok := dispatchingAssignments.Load(record.ID); ok {
			<-ready.(chan struct{})
		}
		if db.DB.Where("id = ?", record.ID).First(&record).Error != nil || !eventTargetsAgent(record, agent) {
			return nil
		}
		event = eventResponse(record)
		if event["metadata"].(map[string]interface{})["dispatch_pending"] == true {
			return nil
		}
	}
	scopeAssignment(event["payload"].(map[string]interface{}), event["metadata"].(map[string]interface{}), agent)
	return event
}
