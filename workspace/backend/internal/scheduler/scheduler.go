// Package scheduler runs background watchdog checks for agent heartbeats,
// orphaned agent turns, and expired human approvals.
package scheduler

import (
	"fmt"
	"log"
	"time"

	"github.com/woowonjae1/52hzAgents/workspace/backend/internal/config"
	"github.com/woowonjae1/52hzAgents/workspace/backend/internal/db"
	"github.com/woowonjae1/52hzAgents/workspace/backend/internal/handlers"
	"github.com/woowonjae1/52hzAgents/workspace/backend/internal/models"
)

// StartScheduler runs periodic liveness and expiration sweeps.
func StartScheduler() {
	go func() {
		log.Println("Starting background watchdog scheduler...")
		ticker := time.NewTicker(5 * time.Second)
		defer ticker.Stop()

		var tickCount uint64
		for range ticker.C {
			tickCount++
			func() {
				defer func() {
					if r := recover(); r != nil {
						log.Printf("Recovered from panic in background scheduler loop: %v", r)
					}
				}()
				// Every 5s: agent liveness & orphaned turn checks
				expireStaleAgents()
				expireOrphanedAgentTurns()

				// Every 15s: expire stale pending approvals
				if tickCount%3 == 0 {
					expirePendingApprovals()
				}
			}()
		}
	}()
}

func expireStaleAgents() {
	if db.DB == nil {
		return
	}
	timeoutSec := 60
	if config.GlobalConfig != nil && config.GlobalConfig.AgentTimeoutSeconds > 0 {
		timeoutSec = config.GlobalConfig.AgentTimeoutSeconds
	}
	cutoffUTC := time.Now().UTC().Add(-time.Duration(timeoutSec) * time.Second)

	var staleMembers []models.WorkspaceMember
	err := db.DB.Where("status IN ? AND (last_heartbeat IS NULL OR last_heartbeat < ?)",
		[]string{"online", "launching"}, cutoffUTC).Find(&staleMembers).Error
	if err != nil || len(staleMembers) == 0 {
		return
	}

	nowMs := time.Now().UnixMilli()
	for _, m := range staleMembers {
		db.DB.Model(&models.WorkspaceMember{}).Where("workspace_id = ? AND agent_name = ?", m.WorkspaceID, m.AgentName).
			Updates(map[string]interface{}{"status": "offline"})

		_ = handlers.PublishWorkspaceStateEvent(m.WorkspaceID, "workspace.member.status", "system:watchdog", "", map[string]interface{}{
			"agent_name":      m.AgentName,
			"status":          "offline",
			"previous_status": m.Status,
			"last_heartbeat":  nowMs,
			"reason":          fmt.Sprintf("Agent heartbeat timed out after %ds silence", timeoutSec),
		})
		log.Printf("scheduler: agent @%s timed out after %ds without heartbeat, marked offline", m.AgentName, timeoutSec)
	}
}

// expireOrphanedAgentTurns lands a turn left `running` by an agent that has
// gone away in `error`, using the same heartbeat timeout as expireStaleAgents.
func expireOrphanedAgentTurns() {
	timeoutSec := 60
	if config.GlobalConfig != nil && config.GlobalConfig.AgentTimeoutSeconds > 0 {
		timeoutSec = config.GlobalConfig.AgentTimeoutSeconds
	}
	handlers.ExpireOrphanedAgentTurns(time.Duration(timeoutSec) * time.Second)
}

// expirePendingApprovals marks expired human review approvals as 'expired'.
func expirePendingApprovals() {
	if db.DB == nil {
		return
	}
	now := time.Now().UTC()
	// 1. Approvals with explicit ExpiresAt
	db.DB.Model(&models.AgentApprovalRecord{}).
		Where("status = ? AND expires_at IS NOT NULL AND expires_at < ?", "pending", now).
		Updates(map[string]interface{}{"status": "expired"})

	// 2. Legacy pending approvals created > 24 hours ago
	cutoff24h := now.Add(-24 * time.Hour)
	db.DB.Model(&models.AgentApprovalRecord{}).
		Where("status = ? AND expires_at IS NULL AND created_at < ?", "pending", cutoff24h).
		Updates(map[string]interface{}{"status": "expired"})
}
