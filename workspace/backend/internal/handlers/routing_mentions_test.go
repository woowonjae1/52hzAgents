package handlers

import (
	"fmt"
	"testing"
	"time"

	"github.com/glebarez/sqlite"
	"github.com/google/uuid"
	"github.com/woowonjae1/52hzAgents/workspace/backend/internal/config"
	"github.com/woowonjae1/52hzAgents/workspace/backend/internal/db"
	"github.com/woowonjae1/52hzAgents/workspace/backend/internal/models"
	"gorm.io/gorm"
)

func setupMentionRouting(t *testing.T, mode string, agents ...string) (models.Workspace, models.Channel) {
	t.Helper()
	database, err := gorm.Open(sqlite.Open(fmt.Sprintf("file:%s?mode=memory&cache=shared", uuid.NewString())), &gorm.Config{})
	if err != nil {
		t.Fatal(err)
	}
	db.DB = database
	if err := db.DB.AutoMigrate(&models.Workspace{}, &models.WorkspaceMember{}, &models.Channel{},
		&models.ChannelMember{}, &models.EventRecord{}); err != nil {
		t.Fatal(err)
	}
	config.GlobalConfig = &config.Config{AgentTimeoutSeconds: 60}

	token := "token"
	workspace := models.Workspace{ID: uuid.NewString(), Name: "mentions", PasswordHash: &token, Status: "active"}
	if err := db.DB.Create(&workspace).Error; err != nil {
		t.Fatal(err)
	}
	channel := models.Channel{ID: uuid.NewString(), WorkspaceID: workspace.ID, Name: "general",
		OrchestrationMode: mode, Status: "active"}
	if err := db.DB.Create(&channel).Error; err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	for _, name := range agents {
		session := name + "-session"
		if err := db.DB.Create(&models.WorkspaceMember{WorkspaceID: workspace.ID, AgentName: name,
			Status: "online", LastHeartbeat: &now, SessionID: &session}).Error; err != nil {
			t.Fatal(err)
		}
		if err := db.DB.Create(&models.ChannelMember{ChannelID: channel.ID, AgentName: name}).Error; err != nil {
			t.Fatal(err)
		}
	}
	return workspace, channel
}

func mentionTargets(t *testing.T, workspaceID, content string) []string {
	t.Helper()
	req := &SendEventRequest{
		Type: "workspace.message.posted", Source: "human:user", Target: "channel/general",
		Payload: map[string]interface{}{"content": content, "message_type": "chat"},
	}
	if err := materializeEvent(workspaceID, req, time.Now().UnixMilli()); err != nil {
		t.Fatal(err)
	}
	targets, _ := req.Metadata["target_agents"].([]string)
	return targets
}

func TestSingleMentionWakesOnlyThatAgent(t *testing.T) {
	workspace, _ := setupMentionRouting(t, "dynamic", "codex-agent", "claude-agent")

	targets := mentionTargets(t, workspace.ID, "@claude-agent have a look")

	if len(targets) != 1 || targets[0] != "claude-agent" {
		t.Fatalf("targets = %v, want claude-agent alone", targets)
	}
}

func TestDynamicRoutesSingleMentionDeterministically(t *testing.T) {
	workspace, _ := setupMentionRouting(t, "dynamic", "codex-agent", "claude-agent")

	targets := mentionTargets(t, workspace.ID, "@codex-agent @claude-agent go")

	if len(targets) != 1 || targets[0] != "codex-agent" {
		t.Fatalf("targets = %v, want [codex-agent]", targets)
	}
}

func TestMentionAddsAgentToChannelForLaterMessages(t *testing.T) {
	workspace, channel := setupMentionRouting(t, "dynamic", "codex-agent", "claude-agent")
	if err := db.DB.Where("channel_id = ?", channel.ID).Delete(&models.ChannelMember{}).Error; err != nil {
		t.Fatal(err)
	}
	if targets := mentionTargets(t, workspace.ID, "@claude-agent review this"); len(targets) != 1 || targets[0] != "claude-agent" {
		t.Fatalf("mention targets = %v, want claude-agent", targets)
	}
	if targets := mentionTargets(t, workspace.ID, "follow up"); len(targets) != 1 || targets[0] != "claude-agent" {
		t.Fatalf("follow-up targets = %v, want the newly added claude-agent", targets)
	}
}
