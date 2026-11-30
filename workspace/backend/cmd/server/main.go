package main // 声明 main 主包。

// 引入所需标准库，以及 Gin 框架和内部编写的配置、数据库、事件处理器、广播 Hub 以及后台调度器。
import (
	"bytes"         // 把内嵌文件包成 ReadSeeker 交给 http.ServeContent。
	"context"       // 优雅关闭的超时控制
	"errors"        // 区分正常关闭与启动失败
	"fmt"           // 用于进行格式化拼接生成监听地址字符串。
	"io/fs"         // 读取内嵌前端导出的 fs.FS。
	"log"           // 用于输出后台服务的启动和错误日志。
	"net/http"      // 包含标准 HTTP 状态码定义。
	"os"            // 文件系统操作与路径探测
	"os/signal"     // SIGINT/SIGTERM 触发优雅关闭
	"path"          // URL 路径（斜杠语义），与 filepath 的平台语义不同
	"path/filepath" // 文件路径处理
	"strconv"       // 进程 ID 转换
	"strings"       // 字符串前缀判断
	"syscall"       // SIGTERM
	"time"          // 监控定时器

	// 内嵌 IANA 时区库。Windows 没有 /usr/share/zoneinfo，缺了它
	// time.LoadLocation("Asia/Shanghai") 会失败，所有定时任务都会静默退回
	// UTC 执行 —— 用户设的"每天九点"会在下午五点跑。
	_ "time/tzdata"

	"github.com/gin-gonic/gin"                                             // Gin Web 核心路由与上下文。
	"github.com/woowonjae1/52hzAgents/workspace/backend/internal/config"   // 环境变量加载包。
	"github.com/woowonjae1/52hzAgents/workspace/backend/internal/db"       // 数据库初始化与 GORM 控制包。
	"github.com/woowonjae1/52hzAgents/workspace/backend/internal/handlers" // 路由处理器实现包。
	"github.com/woowonjae1/52hzAgents/workspace/backend/internal/hub"      // 消息广播 Hub 中继包。
	"github.com/woowonjae1/52hzAgents/workspace/backend/internal/middleware"
	"github.com/woowonjae1/52hzAgents/workspace/backend/internal/scheduler" // 后台定时与周期任务调度包（新增）。
	"github.com/woowonjae1/52hzAgents/workspace/backend/internal/webui"     // 内嵌前端导出，使二进制自包含。
)

// shutdownRequests carries the reason the server should stop. Buffered so a
// request that arrives before the listener is up (the parent dying during DB
// init) is not lost; later requests are dropped, the first one wins.
var shutdownRequests = make(chan string, 1)

func requestShutdown(reason string) {
	select {
	case shutdownRequests <- reason:
	default:
	}
}

func main() { // 服务程序运行主入口函数。
	// The desktop shell's Job Object holder. A different program sharing this
	// binary so the installer ships one executable; see jobguard_windows.go.
	if len(os.Args) > 1 && os.Args[1] == "--job-guard" {
		runJobGuard()
		return
	}

	log.Println("Initializing 52hzAgents Workspace Server (Go Edition)...") // 打印初始化提示日志。

	// Parent watchdog: when the desktop shell that launched us is gone, stop
	// gracefully (close the listener, then SQLite) instead of being orphaned.
	if ppidStr := os.Getenv("PARENT_PID"); ppidStr != "" {
		if ppid, err := strconv.Atoi(ppidStr); err == nil && ppid > 0 {
			log.Printf("[52hz-server] Attached to parent process PID %d with watchdog", ppid)
			watchParent(ppid, func() { requestShutdown(fmt.Sprintf("parent process %d exited", ppid)) })
		}
	}
	signals := make(chan os.Signal, 1)
	signal.Notify(signals, os.Interrupt, syscall.SIGTERM)
	go func() { requestShutdown(fmt.Sprintf("received %v", <-signals)) }()

	// Load configuration
	config.LoadConfig()                                               // 调用并加载所有的环境变量配置。
	log.Printf("Configuration loaded: Host=%s, Port=%d, AuthMode=%s", // 打印已加载的配置项。
		config.GlobalConfig.Host,     // 监听 Host。
		config.GlobalConfig.Port,     // 监听 Port。
		config.GlobalConfig.AuthMode, // 鉴权模式。
	)

	// Initialize Database (SQLite/Postgres) and run migrations
	db.InitDB()                      // 执行数据库建立连接并自动映射表结构。
	handlers.ResetAllDanglingTurns() // 清理历史遗留的悬挂锁，防止排队死锁。

	// Initialize Event Hub
	hub.InitHub() // 初始化并运行高并发的实时消息分发 Hub 中心。

	// Start Background Scheduler
	scheduler.StartScheduler() // 新增：启动后台任务调度协程，用于触发到期的 Timers 及 Routines 周期任务。

	// Initialize Gin router
	router := gin.Default() // 使用默认日志与恢复中间件初始化 Gin。
	_ = router.SetTrustedProxies(nil)
	router.Use(middleware.RateLimit(config.GlobalConfig.RequestsPerMinute))
	router.Use(func(c *gin.Context) {
		origin := c.GetHeader("Origin")
		if origin != "" && config.GlobalConfig.IsAllowedOrigin(origin) {
			c.Header("Access-Control-Allow-Origin", origin)
			c.Header("Vary", "Origin")
			c.Header("Access-Control-Allow-Credentials", "true")
			c.Header("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Workspace-Token")
			c.Header("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
		}
		if c.Request.Method == http.MethodOptions {
			if origin != "" && !config.GlobalConfig.IsAllowedOrigin(origin) {
				c.AbortWithStatus(http.StatusForbidden)
				return
			}
			c.AbortWithStatus(http.StatusNoContent)
			return
		}
		c.Next()
	})

	// Core API routes
	v1 := router.Group("/v1") // 注册 v1 API 版本的路由组。
	{                         // 路由组定义作用域。
		v1.GET("/health", func(c *gin.Context) { // 注册服务健康状况接口。
			c.JSON(http.StatusOK, gin.H{ // 正常返回 200 OK 并列出当前的属性状态。
				"status":     "ok",                           // 状态正常。
				"service":    "52hzagents-workspace-backend", // 服务名标识。
				"auth_mode":  config.GlobalConfig.AuthMode,   // 当前鉴权模式。
				"db_dialect": db.DB.Dialector.Name(),         // 当前数据库驱动类型。
			}) // 渲染返回。
		}) // 结束健康状况路由。
		v1.GET("/health/hub", handlers.HubStats)

		// 注册实时事件接口路由组：
		v1.POST("/events", handlers.SendEvent) // 客户端或 Agent 提交新事件的接口。
		v1.GET("/events", handlers.ListEvents)
		v1.GET("/events/latest-per-channel", handlers.LatestEventsPerChannel)
		v1.GET("/events/stream", handlers.StreamEventsSSE) // 建立 SSE 单向实时数据推送的接口。
		v1.GET("/events/ws", handlers.StreamEventsWS)      // 建立 WebSocket 双向实时数据流通道的接口。

		// 注册工作区管理接口：
		v1.POST("/workspaces", handlers.CreateWorkspace) // 新建工作区接口。
		v1.GET("/workspaces", handlers.ListWorkspaces)
		v1.POST("/token/resolve", handlers.ResolveToken)
		v1.GET("/workspaces/:workspace_id", handlers.GetWorkspace) // 获取指定工作区详情。
		v1.PATCH("/workspaces/:workspace_id", handlers.UpdateWorkspace)
		v1.DELETE("/workspaces/:workspace_id", handlers.DeleteWorkspace)                    // 软删除工作区。
		v1.PATCH("/workspaces/:workspace_id/channels/:channel_name", handlers.PatchChannel) // 修改会话通道属性。
		v1.GET("/workspaces/:workspace_id/channels/:channel_name", handlers.GetChannel)     // 获取单通道详情。
		v1.GET("/workspaces/:workspace_id/policy/exec", handlers.GetWorkspaceExecPolicy)    // 获取命令执行安全策略
		v1.PUT("/workspaces/:workspace_id/policy/exec", handlers.UpdateWorkspaceExecPolicy) // 更新命令执行安全策略

		// 注册 Agent 节点接入网络接口：
		v1.POST("/join", handlers.JoinNetwork)                                 // Agent 登入工作区网络接口。
		v1.POST("/leave", handlers.LeaveNetwork)                               // Agent 退出工作区网络接口。
		v1.POST("/workspaces/:workspace_id/presence", handlers.UpdatePresence) // Agent 定时在线心跳保活接口。
		v1.GET("/discover", handlers.DiscoverNetwork)
		v1.GET("/profile", handlers.NetworkProfile)
		v1.POST("/agents/:agent_name/launch", handlers.LaunchAgent)

		// 注册共享文件管理接口：
		v1.POST("/files", handlers.UploadFileMultipart)      // multipart/form-data 文件上传。
		v1.POST("/files/base64", handlers.UploadFileBase64)  // Base64 JSON 格式文件上传（面向 Agent）。
		v1.GET("/files", handlers.ListFiles)                 // 列出工作区内的文件列表（分页）。
		v1.GET("/files/:file_id/info", handlers.GetFileInfo) // 获取单一文件元数据信息。
		v1.GET("/files/:file_id", handlers.DownloadFile)     // 物理文件流式下载读取接口。
		v1.DELETE("/files/:file_id", handlers.DeleteFile)    // 逻辑删除文件及其物理存储。

		// Agent 运行态、回合状态、日志与审批：
		v1.POST("/workspaces/:workspace_id/agents/:agent_name/runtime", handlers.ReportAgentRuntime)
		v1.GET("/workspaces/:workspace_id/agents/:agent_name/runtime", handlers.GetAgentRuntime)
		v1.GET("/workspaces/:workspace_id/agents/runtime", handlers.ListAgentRuntimes)
		v1.POST("/workspaces/:workspace_id/agents/:agent_name/usage", handlers.ReportAgentUsage)
		v1.GET("/workspaces/:workspace_id/agents/:agent_name/usage", handlers.GetAgentUsage)
		v1.POST("/workspaces/:workspace_id/agents/:agent_name/turn", handlers.ReportAgentTurn)
		v1.GET("/workspaces/:workspace_id/agent-turns", handlers.ListAgentTurns)
		v1.POST("/workspaces/:workspace_id/agents/:agent_name/logs", handlers.CreateAgentLog)
		v1.GET("/workspaces/:workspace_id/agents/:agent_name/logs", handlers.ListAgentLogs)
		v1.POST("/approvals", handlers.CreateAgentApproval)
		v1.GET("/approvals", handlers.ListAgentApprovals)
		v1.PATCH("/approvals/:approval_id", handlers.ResolveAgentApproval)

		// Agent Catalog & Cloud Agents
		v1.GET("/agent-catalog", handlers.GetAgentCatalog)
		v1.POST("/agents", handlers.CreateAgent)
		v1.GET("/cloud-agents/providers", handlers.GetCloudAgentProviders)
		v1.GET("/cloud-agents", handlers.ListCloudAgents)
		v1.POST("/cloud-agents", handlers.AddCloudAgent)
		v1.PATCH("/cloud-agents/:agent_name", handlers.UpdateCloudAgent)
		v1.DELETE("/cloud-agents/:agent_name", handlers.RemoveCloudAgent)

		// 成员管理：
		v1.PATCH("/workspaces/:workspace_id/members/:agent_name", handlers.UpdateMember)
		v1.DELETE("/workspaces/:workspace_id/members/:agent_name", handlers.RemoveMember)

		// Real Terminal Shell Command Execution:
		v1.POST("/terminal/execute", handlers.ExecuteTerminalCommand)

		// Git 版本控制接口：
		v1.GET("/git/status", handlers.GetGitStatus)
		v1.GET("/git/branches", handlers.ListGitBranches)
		v1.GET("/git/log", handlers.GetGitLog)
		v1.GET("/git/diff", handlers.GetGitDiff)
		v1.POST("/git/stage", handlers.StageGitFiles)
		v1.POST("/git/unstage", handlers.UnstageGitFiles)
		v1.POST("/git/commit", handlers.CreateGitCommit)
		v1.POST("/git/checkout", handlers.CheckoutGitBranch)
		v1.POST("/git/discard", handlers.DiscardGitChanges)
		v1.POST("/git/fetch", handlers.FetchGitRemote)
		v1.POST("/git/pull", handlers.PullGitRemote)
		v1.POST("/git/push", handlers.PushGitRemote)
		// Which files did this agent touch during this task:
		v1.GET("/git/turn-changes", handlers.ListTurnChanges)
		v1.POST("/git/turn-rollback", handlers.RollbackTurnChanges)

		// 补充：输入指示、DM 会话、成员移除与认领：
		v1.POST("/composing", handlers.ComposingSignal)
		v1.GET("/events/conversations", handlers.ListConversations)
		v1.POST("/remove", handlers.RemoveAgentFromNetwork)
		v1.POST("/workspaces/:workspace_id/claim", handlers.ClaimWorkspace)
		v1.POST("/system/open-path", handlers.OpenLocalPath)

		// Local Project Filesystem Explorer:
		v1.GET("/fs/tree", handlers.GetFSTree)
		v1.GET("/fs/content", handlers.GetFSFileContent)
	} // 结束路由组作用域。

	// Legacy /health endpoint matching the health checks
	router.GET("/api/health", func(c *gin.Context) { // 兼容旧有的 /api/health 查询路由。
		c.JSON(http.StatusOK, gin.H{ // 返回正常 200。
			"status": "ok", // 回复状态。
		}) // 渲染。
	}) // 结束。

	// Static frontend serving (for standalone single-binary / desktop mode)
	staticPaths := []string{
		os.Getenv("FRONTEND_STATIC_PATH"),
		"./public",
		"./frontend_out",
		"../frontend/out",
		"../../frontend/out",
	}
	var staticDir string
	for _, p := range staticPaths {
		if p != "" {
			if stat, err := os.Stat(p); err == nil && stat.IsDir() {
				staticDir = p
				break
			}
		}
	}
	/*
		A DISK EXPORT WINS OVER THE EMBEDDED ONE.

		The embedded copy is frozen at compile time, so during frontend work it
		is whatever was baked into the last `go build` -- and rebuilding Go to
		see a CSS change is not a workflow. When a real `out/` sits on disk it
		is the newer of the two by definition, so it goes first. A shipped
		binary has no such directory beside it and falls through to the embed,
		which is the whole point: one file that serves itself.
	*/
	embeddedUI, hasEmbeddedUI := webui.FS()

	if staticDir != "" || hasEmbeddedUI {
		// Each returns true once it has written the response.
		fromDisk := func(c *gin.Context, name string) bool {
			full := filepath.Join(staticDir, filepath.FromSlash(name))
			if stat, err := os.Stat(full); err == nil && !stat.IsDir() {
				if strings.HasSuffix(name, ".html") || name == "index.html" {
					c.Header("Cache-Control", "no-cache, no-store, must-revalidate")
					c.Header("Pragma", "no-cache")
					c.Header("Expires", "0")
				}
				c.File(full)
				return true
			}
			return false
		}
		fromEmbed := func(c *gin.Context, name string) bool {
			data, err := fs.ReadFile(embeddedUI, name)
			if err != nil {
				return false
			}
			if strings.HasSuffix(name, ".html") || name == "index.html" {
				c.Header("Cache-Control", "no-cache, no-store, must-revalidate")
				c.Header("Pragma", "no-cache")
				c.Header("Expires", "0")
			}
			// ServeContent, not c.Data: it sets Content-Type from the
			// extension and answers Range requests, which matters for the
			// fonts and the few media files in the export.
			http.ServeContent(c.Writer, c.Request, name, time.Time{}, bytes.NewReader(data))
			return true
		}

		try := fromEmbed
		if staticDir != "" {
			try = fromDisk
			log.Printf("Serving frontend from %s (on disk)", staticDir)
		} else {
			log.Printf("Serving frontend from the embedded build")
		}

		router.NoRoute(func(c *gin.Context) {
			reqPath := c.Request.URL.Path
			if strings.HasPrefix(reqPath, "/v1/") || strings.HasPrefix(reqPath, "/api/") {
				c.JSON(http.StatusNotFound, gin.H{"error": "API route not found"})
				return
			}

			/*
				`trailingSlash: true` IN next.config.mjs MEANS DIRECTORY INDEXES.

				The export writes `/quickbar/` as `quickbar/index.html`, never
				`quickbar.html`. The previous version tried the path itself,
				then `path + ".html"`, then fell back to the ROOT index -- so
				every sub-route was served the home page and only recovered
				because the client-side router re-resolved it after hydration.
				That is a flash of the wrong screen on every deep link.

				`dir/index.html` is therefore tried BEFORE `path.html`, and the
				root index stays last as the genuine SPA fallback.
			*/
			clean := strings.TrimPrefix(path.Clean("/"+reqPath), "/")
			for _, candidate := range []string{
				clean,
				path.Join(clean, "index.html"),
				clean + ".html",
				"index.html",
			} {
				if candidate == "" || candidate == "." {
					continue
				}
				if try(c, candidate) {
					return
				}
			}
			c.JSON(http.StatusNotFound, gin.H{"error": "not found"})
		})
	} else {
		log.Printf("No frontend found (none on disk, none embedded) - serving API only")
	}

	address := fmt.Sprintf("%s:%d", config.GlobalConfig.Host, config.GlobalConfig.Port) // 格式化拼接生成服务监听地址。
	log.Printf("Starting server on %s", address)                                        // 打印准备开始监听的日志。
	srv := &http.Server{Addr: address, Handler: router}
	go func() {
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatalf("Server failed to run: %v", err) // 如果运行失败，强制崩溃退出并打印日志。
		}
	}()

	reason := <-shutdownRequests
	log.Printf("[52hz-server] Shutting down: %s", reason)
	// SSE streams never go idle, so Shutdown waits out the whole timeout while
	// they are open. Keep it short: nothing is waiting on an orderly goodbye.
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	if err := srv.Shutdown(ctx); err != nil && !errors.Is(err, context.DeadlineExceeded) {
		log.Printf("[52hz-server] HTTP shutdown: %v", err)
	}
	// Closing the pool is what checkpoints SQLite's WAL back into the main
	// file. os.Exit, which this used to call, skipped it.
	if err := db.Close(); err != nil {
		log.Printf("[52hz-server] Closing database: %v", err)
	}
	log.Printf("[52hz-server] Stopped")
} // 结束 main 函数。
