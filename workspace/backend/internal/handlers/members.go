package handlers

// Workspace member management.
//
//	DELETE /v1/workspaces/:workspace_id/members/:agent_name   Remove an agent
//	PATCH  /v1/workspaces/:workspace_id/members/:agent_name   Update agent metadata

import (
	"encoding/json"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"

	"github.com/gin-gonic/gin"
	"github.com/woowonjae1/52hzAgents/workspace/backend/internal/db"
	"github.com/woowonjae1/52hzAgents/workspace/backend/internal/models"
)

// workspaceForParam resolves the :workspace_id path param and enforces the
// workspace credential.
func workspaceForParam(c *gin.Context) (*models.Workspace, bool) {
	workspace, err := resolveWorkspace(c.Param("workspace_id"))
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "Workspace not found"})
		return nil, false
	}
	if !authorizeWorkspace(c, workspace) {
		return nil, false
	}
	return workspace, true
}

func memberForParam(c *gin.Context, workspace *models.Workspace) (*models.WorkspaceMember, bool) {
	agentName := agentNameFromSource(c.Param("agent_name"))
	var member models.WorkspaceMember
	if err := db.DB.Where("workspace_id = ? AND agent_name = ?", workspace.ID, agentName).
		First(&member).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "Member not found"})
		return nil, false
	}
	return &member, true
}

// RemoveMember handles DELETE /v1/workspaces/:workspace_id/members/:agent_name.
func RemoveMember(c *gin.Context) {
	workspace, ok := workspaceForParam(c)
	if !ok {
		return
	}
	member, ok := memberForParam(c, workspace)
	if !ok {
		return
	}
	if err := db.DB.Delete(member).Error; err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to remove member"})
		return
	}
	_ = PublishWorkspaceStateEvent(workspace.ID, "workspace.member.removed", "human:user", "", gin.H{
		"agent_name": member.AgentName,
	})
	c.JSON(http.StatusOK, gin.H{"agent_name": member.AgentName, "removed": true})
}

type memberUpdateRequest struct {
	Description   *string         `json:"description"`
	Role          *string         `json:"role"`
	EnabledSkills map[string]bool `json:"enabled_skills"`
	Autostart     *bool           `json:"autostart"`
}

func syncAgentAutostart(agentName, action string) {
	home, _ := os.UserHomeDir()
	wwjPkgBin := filepath.Join(home, ".52hzagents", "packages", "wwj", "bin", "agent-connector.js")
	var cmd *exec.Cmd
	if _, err := exec.LookPath("wwj"); err == nil {
		cmd = exec.Command("wwj", "autostart", agentName, action)
	} else if _, statErr := os.Stat(wwjPkgBin); statErr == nil {
		cmd = resolveNodeCommand(wwjPkgBin, "autostart", agentName, action)
	} else {
		localBin := filepath.Join("..", "..", "packages", "wwj", "bin", "agent-connector.js")
		if _, statErr := os.Stat(localBin); statErr == nil {
			cmd = resolveNodeCommand(localBin, "autostart", agentName, action)
		} else {
			cmd = resolveNodeCommand("packages/wwj/bin/agent-connector.js", "autostart", agentName, action)
		}
	}
	if cmd != nil {
		setWindowsHidden(cmd)
		_ = cmd.Run()
	}
}

// UpdateMember handles PATCH /v1/workspaces/:workspace_id/members/:agent_name.
func UpdateMember(c *gin.Context) {
	workspace, ok := workspaceForParam(c)
	if !ok {
		return
	}
	var req memberUpdateRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	member, ok := memberForParam(c, workspace)
	if !ok {
		return
	}
	updates := map[string]interface{}{}
	if req.Description != nil {
		updates["description"] = *req.Description
		member.Description = req.Description
	}
	if req.Role != nil {
		updates["role"] = *req.Role
		member.Role = *req.Role
	}
	if req.EnabledSkills != nil {
		skillsBytes, _ := json.Marshal(req.EnabledSkills)
		updates["enabled_skills"] = skillsBytes
		member.EnabledSkills = skillsBytes
	}
	if req.Autostart != nil {
		updates["autostart"] = *req.Autostart
		member.Autostart = *req.Autostart

		action := "disable"
		if *req.Autostart {
			action = "enable"
		}
		syncAgentAutostart(member.AgentName, action)
	}
	if len(updates) > 0 {
		if err := db.DB.Model(member).Updates(updates).Error; err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to update member"})
			return
		}
	}
	c.JSON(http.StatusOK, gin.H{
		"agentName":     member.AgentName,
		"description":   member.Description,
		"role":          member.Role,
		"autostart":     member.Autostart,
		"enabledSkills": decodeJSONMap(member.EnabledSkills),
	})
}
