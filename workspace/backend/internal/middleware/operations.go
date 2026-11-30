package middleware

import (
	"net/http"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
)

type rateWindow struct {
	startedAt time.Time
	count     int
}

// RateLimit uses a fixed one-minute window per client IP.
func RateLimit(requestsPerMinute int) gin.HandlerFunc {
	var (
		mu        sync.Mutex
		clients   = make(map[string]rateWindow)
		lastSweep time.Time
	)
	return func(c *gin.Context) {
		if c.Request.URL.Path == "/v1/health" || c.Request.URL.Path == "/api/health" {
			c.Next()
			return
		}
		now := time.Now()
		key := c.ClientIP()
		mu.Lock()
		if now.Sub(lastSweep) >= time.Minute {
			for ip, w := range clients {
				if now.Sub(w.startedAt) >= 2*time.Minute {
					delete(clients, ip)
				}
			}
			lastSweep = now
		}
		window := clients[key]
		if window.startedAt.IsZero() || now.Sub(window.startedAt) >= time.Minute {
			window = rateWindow{startedAt: now}
		}
		window.count++
		clients[key] = window
		allowed := window.count <= requestsPerMinute
		mu.Unlock()
		if !allowed {
			c.Header("Retry-After", "60")
			c.AbortWithStatusJSON(http.StatusTooManyRequests, gin.H{"error": "rate_limit_exceeded"})
			return
		}
		c.Next()
	}
}
