package scheduler

import (
	"testing"
	"time"

	"github.com/glebarez/sqlite"
	"github.com/google/uuid"
	"github.com/woowonjae1/52hzAgents/workspace/backend/internal/config"
	"github.com/woowonjae1/52hzAgents/workspace/backend/internal/db"
	"github.com/woowonjae1/52hzAgents/workspace/backend/internal/models"
	"gorm.io/gorm"
)

func setupTestDB(t *testing.T) {
	database, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	if err != nil {
		t.Fatalf("failed to open sqlite in-memory db: %v", err)
	}
	if sqlDB, err := database.DB(); err == nil {
		sqlDB.SetMaxOpenConns(1)
	}
	db.DB = database
	err = db.DB.AutoMigrate(
		&models.Channel{},
		&models.AgentApprovalRecord{},
		&models.WorkspaceMember{},
		&models.EventRecord{},
	)
	if err != nil {
		t.Fatalf("failed to auto migrate: %v", err)
	}
	config.GlobalConfig = &config.Config{
		AgentTimeoutSeconds: 5,
	}
}

func TestExpirePendingApprovals(t *testing.T) {
	setupTestDB(t)

	wsID := uuid.NewString()
	now := time.Now().UTC()

	// 1. Expired approval with explicit ExpiresAt in the past
	past := now.Add(-10 * time.Minute)
	app1 := models.AgentApprovalRecord{
		ID:          uuid.NewString(),
		WorkspaceID: wsID,
		AgentName:   "coder",
		RequestedBy: "coder",
		Action:      "terminal.execute",
		Status:      "pending",
		ExpiresAt:   &past,
	}
	db.DB.Create(&app1)

	// 2. Fresh approval with ExpiresAt in the future
	future := now.Add(10 * time.Minute)
	app2 := models.AgentApprovalRecord{
		ID:          uuid.NewString(),
		WorkspaceID: wsID,
		AgentName:   "coder",
		RequestedBy: "coder",
		Action:      "terminal.execute",
		Status:      "pending",
		ExpiresAt:   &future,
	}
	db.DB.Create(&app2)

	// Run sweeper
	expirePendingApprovals()

	var res1, res2 models.AgentApprovalRecord
	db.DB.Where("id = ?", app1.ID).First(&res1)
	db.DB.Where("id = ?", app2.ID).First(&res2)

	if res1.Status != "expired" {
		t.Errorf("Expected app1 status to be 'expired', got '%s'", res1.Status)
	}
	if res2.Status != "pending" {
		t.Errorf("Expected app2 status to remain 'pending', got '%s'", res2.Status)
	}
}
