package agent

import (
	"math"
	"testing"
)

func TestCPUUsage(t *testing.T) {
	previous := cpuTicks{total: 1000, idle: 700}
	current := cpuTicks{total: 1200, idle: 820}
	usage, ok := cpuUsage(previous, current)
	if !ok || math.Abs(usage-40) > 1e-9 {
		t.Fatalf("cpuUsage() = %v, %v, want 40, true", usage, ok)
	}

	if _, ok := cpuUsage(current, previous); ok {
		t.Fatal("cpuUsage() accepted counters that moved backwards")
	}
	if _, ok := cpuUsage(previous, previous); ok {
		t.Fatal("cpuUsage() accepted an empty interval")
	}
}
