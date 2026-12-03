package svc

import (
	"bufio"
	"context"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"time"

	"msm8916d/internal/auth"
	"msm8916d/internal/buildinfo"
	"msm8916d/internal/config"
	"msm8916d/internal/netutil"
	"msm8916d/internal/sysinfo"
)

// SystemInfo is the system page payload.
type SystemInfo struct {
	sysinfo.Snapshot
	Version     string `json:"version"`
	Commit      string `json:"commit"`
	BuildTime   string `json:"build_time"`
	DiskTotal   uint64 `json:"disk_total"`
	DiskUsed    uint64 `json:"disk_used"`
	DiskFree    uint64 `json:"disk_free"`
	LoadText    string `json:"load_text"`
	UptimeText  string `json:"uptime_text"`
	FrpcLogPath string `json:"frpc_log_path"`
	// FrpcActive reports whether the frpc unit is currently running.
	FrpcActive    bool `json:"frpc_active"`
	SessionHours int  `json:"session_hours"`
}

// SystemInfo collects a fresh snapshot with disk and build metadata.
func (m *Manager) SystemInfo(ctx context.Context) *SystemInfo {
	s := sysinfo.Collect()
	out := &SystemInfo{
		Snapshot:    s,
		Version:     buildinfo.Version,
		Commit:      buildinfo.Commit,
		BuildTime:   buildinfo.BuildTime,
		LoadText:    fmt.Sprintf("%.2f / %.2f / %.2f", s.Load1, s.Load5, s.Load15),
		UptimeText:  formatDuration(s.UptimeSec),
		FrpcLogPath: m.Config().System.FrpcLogPath,
		FrpcActive:  m.FrpcActive(ctx),
		SessionHours: m.Config().SessionHours,
	}
	if res := m.runner.Run(ctx, 6*time.Second, "df", "-Pk", "/"); res.Err == nil {
		if total, used, free, ok := sysinfo.ParseDF(res.Stdout); ok {
			out.DiskTotal, out.DiskUsed, out.DiskFree = total, used, free
		}
	}
	return out
}

func formatDuration(sec int64) string {
	if sec <= 0 {
		return "-"
	}
	d := time.Duration(sec) * time.Second
	days := int64(d.Hours()) / 24
	hours := int64(d.Hours()) % 24
	mins := int64(d.Minutes()) % 60
	if days > 0 {
		return fmt.Sprintf("%d 天 %d 小时 %d 分", days, hours, mins)
	}
	if hours > 0 {
		return fmt.Sprintf("%d 小时 %d 分", hours, mins)
	}
	return fmt.Sprintf("%d 分", mins)
}

// Reboot restarts the device.
func (m *Manager) Reboot(ctx context.Context) error {
	cfg := m.Config()
	if !cfg.System.AllowReboot {
		return fmt.Errorf("设备重启已被配置禁用")
	}
	m.store.Save()
	if _, err := m.Run(ctx, 10*time.Second, "systemctl", "reboot"); err != nil {
		if _, err2 := m.Run(ctx, 10*time.Second, "reboot"); err2 != nil {
			return fmt.Errorf("重启失败: %w", err)
		}
	}
	return nil
}

// Poweroff shuts the device down.
func (m *Manager) Poweroff(ctx context.Context) error {
	cfg := m.Config()
	if !cfg.System.AllowPoweroff {
		return fmt.Errorf("设备关机已被配置禁用")
	}
	m.store.Save()
	if _, err := m.Run(ctx, 10*time.Second, "systemctl", "poweroff"); err != nil {
		if _, err2 := m.Run(ctx, 10*time.Second, "poweroff"); err2 != nil {
			return fmt.Errorf("关机失败: %w", err)
		}
	}
	return nil
}

// ResetModem performs a soft reset of the cellular modem.
func (m *Manager) ResetModem(ctx context.Context) error {
	idx, err := m.modemIndexOrErr(ctx)
	if err != nil {
		return err
	}
	if _, err := m.mmcli(ctx, 30*time.Second, "-m", idx, "--reset"); err != nil {
		return fmt.Errorf("重置模块失败: %w", err)
	}
	return nil
}

// FactoryReset restores defaults and clears persisted state. The admin
// password is preserved by default so the device is never left with an
// unknown credential.
func (m *Manager) FactoryReset(ctx context.Context, keepPassword bool) error {
	cfg := m.Config()
	if !cfg.System.AllowFactoryReset {
		return fmt.Errorf("恢复出厂设置已被配置禁用")
	}
	if m.BridgeActive() {
		_ = m.DisableBridge(ctx)
	}
	// The state that drives the transparent proxy and the VPN intent is
	// gone after the reset; leave the matching runtime artifacts behind
	// would blackhole traffic until the next manual stop.
	m.removeTransparentProxy(ctx)
	if unit := cfg.VPN.ServiceName; unit != "" && m.unitActive(ctx, unit) {
		if _, err := m.Run(ctx, 40*time.Second, "systemctl", "stop", unit); err != nil {
			m.log.Printf("恢复出厂：停止 %s 失败: %v", unit, err)
		}
	}
	next := config.Default()
	if keepPassword {
		next.AdminUser = cfg.AdminUser
		next.PasswordHash = cfg.PasswordHash
		next.SessionHours = cfg.SessionHours
		next.Listen = cfg.Listen
	}
	if err := m.SetConfig(next); err != nil {
		return err
	}
	if err := m.store.Reset(); err != nil {
		return fmt.Errorf("清除状态失败: %w", err)
	}
	m.stopStandaloneAP(ctx)
	_ = m.syncBlockedSet(ctx)
	return nil
}

// ChangePassword verifies and replaces the admin password.
func (m *Manager) ChangePassword(oldPassword, newPassword string) error {
	cfg := m.Config()
	if cfg.PasswordHash != "" && !auth.VerifyPassword(oldPassword, cfg.PasswordHash) {
		return fmt.Errorf("当前密码不正确")
	}
	if len(newPassword) < 8 {
		return fmt.Errorf("新密码至少需要 8 个字符")
	}
	if len(newPassword) > 128 {
		return fmt.Errorf("新密码过长")
	}
	hash, err := auth.HashPassword(newPassword)
	if err != nil {
		return err
	}
	if err := m.Update(func(c *config.Config) error {
		c.PasswordHash = hash
		return nil
	}); err != nil {
		return err
	}
	// The initial password is no longer valid once the operator changed it.
	_ = os.Remove(filepath.Join(filepath.Dir(m.cfgPath), "initial-password"))
	return nil
}

// SetLanguage persists the UI language.
func (m *Manager) SetLanguage(lang string) error {
	if lang != "zh" && lang != "en" {
		return fmt.Errorf("语言必须是 zh 或 en")
	}
	return m.Update(func(c *config.Config) error {
		c.Language = lang
		return nil
	})
}

// SetAdminUser renames the administrator account.
func (m *Manager) SetAdminUser(user string) error {
	return m.Update(func(c *config.Config) error {
		c.AdminUser = strings.TrimSpace(user)
		return nil
	})
}

// SetSessionHours changes the session lifetime (applies to new logins).
func (m *Manager) SetSessionHours(h int) error {
	return m.Update(func(c *config.Config) error {
		c.SessionHours = h
		return nil
	})
}

// Logs returns recent journal entries.
func (m *Manager) Logs(ctx context.Context, lines int, unit string) (string, error) {
	cfg := m.Config()
	if lines < 10 {
		lines = cfg.System.LogLines
	}
	if lines < 10 {
		lines = 200
	}
	if lines > 2000 {
		lines = 2000
	}
	unit = strings.TrimSpace(unit)
	if unit != "" && !regexp.MustCompile(`^[A-Za-z0-9_.@-]{1,64}$`).MatchString(unit) {
		return "", fmt.Errorf("日志单元名称无效")
	}
	if m.Available("journalctl") {
		args := []string{"--no-pager", "-r", "-o", "short-iso", "-n", strconv.Itoa(lines)}
		if unit != "" {
			args = append(args, "-u", unit)
		}
		if out, err := m.Run(ctx, 15*time.Second, "journalctl", args...); err == nil {
			return out, nil
		}
	}
	for _, path := range []string{"/var/log/syslog", "/var/log/messages", "/var/log/daemon.log"} {
		if text, err := tailFile(path, lines); err == nil {
			return text, nil
		}
	}
	return "", fmt.Errorf("无法读取系统日志（未安装 journalctl 且没有 syslog）")
}

// FrpcStatus is the frpc page payload.
type FrpcStatus struct {
	Active     bool   `json:"active"`
	Enabled    bool   `json:"enabled"`
	Version    string `json:"version"`
	Binary     string `json:"binary"`
	ConfigPath string `json:"config_path"`
	LogPath    string `json:"log_path"`
}

// FrpcStatus collects the frpc service state for the dedicated page.
func (m *Manager) FrpcStatus(ctx context.Context) *FrpcStatus {
	cfg := m.Config().System
	st := &FrpcStatus{
		Active:     m.unitActive(ctx, "frpc"),
		Enabled:    m.unitEnabled(ctx, "frpc"),
		Binary:     frpcBinary(),
		ConfigPath: cfg.FrpcConfigPath,
		LogPath:    cfg.FrpcLogPath,
	}
	if st.Binary != "" {
		if out := m.RunTry(ctx, 5*time.Second, st.Binary, "--version"); out != "" {
			st.Version = strings.TrimSpace(strings.SplitN(out, "\n", 2)[0])
		}
	}
	return st
}

// frpcBinary locates the frpc executable.
func frpcBinary() string {
	for _, p := range []string{"/usr/local/bin/frpc", "/usr/bin/frpc"} {
		if st, err := os.Stat(p); err == nil && !st.IsDir() {
			return p
		}
	}
	return ""
}

// FrpcRawConfig returns the TOML currently used by frpc.
func (m *Manager) FrpcRawConfig() (string, error) {
	path := m.Config().System.FrpcConfigPath
	data, err := os.ReadFile(path)
	if err != nil {
		if os.IsNotExist(err) {
			return "", nil
		}
		return "", fmt.Errorf("读取 frpc 配置失败: %w", err)
	}
	return string(data), nil
}

// SaveFrpcRawConfig validates the TOML with "frpc verify" and installs it.
// A running client is restarted so the change takes effect immediately.
func (m *Manager) SaveFrpcRawConfig(ctx context.Context, text string) error {
	if strings.TrimSpace(text) == "" {
		return fmt.Errorf("配置内容为空")
	}
	bin := frpcBinary()
	if bin == "" {
		return fmt.Errorf("未找到 frpc 程序，无法校验配置")
	}
	path := m.Config().System.FrpcConfigPath
	tmp, err := os.CreateTemp("", "msm8916-frpc-*.toml")
	if err != nil {
		return fmt.Errorf("创建临时文件失败: %w", err)
	}
	tmpName := tmp.Name()
	defer os.Remove(tmpName)
	if _, err := tmp.WriteString(text); err != nil {
		tmp.Close()
		return err
	}
	tmp.Close()
	if _, err := m.Run(ctx, 20*time.Second, bin, "verify", "-c", tmpName); err != nil {
		return fmt.Errorf("配置校验未通过: %w", err)
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	if err := os.WriteFile(path, []byte(text), 0o600); err != nil {
		return fmt.Errorf("写入配置失败: %w", err)
	}
	if m.unitActive(ctx, "frpc") {
		if _, err := m.Run(ctx, 30*time.Second, "systemctl", "restart", "frpc"); err != nil {
			return fmt.Errorf("配置已保存，但重启 frpc 失败: %w", err)
		}
	}
	return nil
}

// SetFrpcLogPath stores the path of the frpc log file shown on the system page.
func (m *Manager) SetFrpcLogPath(path string) error {
	path = strings.TrimSpace(path)
	return m.Update(func(c *config.Config) error {
		c.System.FrpcLogPath = path
		return nil
	})
}

// FrpcActive reports whether the frpc unit is running.
func (m *Manager) FrpcActive(ctx context.Context) bool {
	if !m.Available("systemctl") {
		return false
	}
	return strings.TrimSpace(m.RunTry(ctx, 5*time.Second, "systemctl", "is-active", "frpc")) == "active"
}

// RestartFrpc restarts the frpc unit and waits until it is running again, so the
// page can show the result right away instead of a stale "inactive".
func (m *Manager) RestartFrpc(ctx context.Context) error {
	if !m.Available("systemctl") {
		return fmt.Errorf("未找到 systemctl，无法重启 frpc")
	}
	if _, err := m.Run(ctx, 30*time.Second, "systemctl", "restart", "frpc"); err != nil {
		return fmt.Errorf("重启 frpc 失败: %w", err)
	}
	deadline := time.Now().Add(8 * time.Second)
	for {
		if m.FrpcActive(ctx) {
			return nil
		}
		if time.Now().After(deadline) {
			return fmt.Errorf("frpc 已重启，但当前不是运行状态，请查看下方日志")
		}
		if !sleepCtx(ctx, 500*time.Millisecond) {
			return ctx.Err()
		}
	}
}

// ReadLogFile returns the last lines of an absolute log file path, newest first.
func (m *Manager) ReadLogFile(path string, lines int) (string, error) {
	path = strings.TrimSpace(path)
	if path == "" {
		return "", fmt.Errorf("请先填写日志文件路径")
	}
	if !filepath.IsAbs(path) {
		return "", fmt.Errorf("日志路径必须是绝对路径")
	}
	if lines < 10 {
		lines = m.Config().System.LogLines
	}
	if lines < 10 {
		lines = 200
	}
	if lines > 2000 {
		lines = 2000
	}
	st, err := os.Stat(path)
	if err != nil {
		return "", fmt.Errorf("无法读取日志文件: %w", err)
	}
	if !st.Mode().IsRegular() {
		return "", fmt.Errorf("日志路径不是普通文件: %s", path)
	}
	text, err := tailFile(path, lines)
	if err != nil {
		return "", fmt.Errorf("读取日志失败: %w", err)
	}
	return text, nil
}

func tailFile(path string, lines int) (string, error) {
	f, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil {
		return "", err
	}
	const maxRead = 4 << 20
	start := st.Size() - maxRead
	if start < 0 {
		start = 0
	}
	if _, err := f.Seek(start, 0); err != nil {
		return "", err
	}
	var all []string
	sc := bufio.NewScanner(f)
	sc.Buffer(make([]byte, 0, 64*1024), 1024*1024)
	for sc.Scan() {
		all = append(all, sc.Text())
	}
	if len(all) > lines {
		all = all[len(all)-lines:]
	}
	// Newest entries first so the UI shows the latest line at the top.
	for i, j := 0, len(all)-1; i < j; i, j = i+1, j-1 {
		all[i], all[j] = all[j], all[i]
	}
	return strings.Join(all, "\n"), nil
}

// LEDInfo is one controllable LED.
type LEDInfo struct {
	Name       string   `json:"name"`
	Trigger    string   `json:"trigger"`
	Brightness int      `json:"brightness"`
	Max        int      `json:"max_brightness"`
	Triggers   []string `json:"triggers"`
}

// ListLEDs enumerates /sys/class/leds.
func (m *Manager) ListLEDs() []LEDInfo {
	dirs, _ := filepath.Glob("/sys/class/leds/*")
	var out []LEDInfo
	for _, d := range dirs {
		name := filepath.Base(d)
		info := LEDInfo{Name: name, Max: 255}
		trigger := sysinfo.ReadText(filepath.Join(d, "trigger"), 4096)
		info.Triggers = parseTriggerList(trigger)
		info.Trigger = activeTrigger(trigger)
		if v, err := strconv.Atoi(sysinfo.ReadText(filepath.Join(d, "brightness"), 32)); err == nil {
			info.Brightness = v
		}
		if v, err := strconv.Atoi(sysinfo.ReadText(filepath.Join(d, "max_brightness"), 32)); err == nil && v > 0 {
			info.Max = v
		}
		out = append(out, info)
	}
	return out
}

func parseTriggerList(s string) []string {
	var out []string
	for _, f := range strings.Fields(s) {
		f = strings.Trim(f, "[]")
		if f != "" {
			out = append(out, f)
		}
	}
	return out
}

func activeTrigger(s string) string {
	for _, f := range strings.Fields(s) {
		if strings.HasPrefix(f, "[") && strings.HasSuffix(f, "]") {
			return strings.Trim(f, "[]")
		}
	}
	return ""
}

// SetLED changes a LED trigger and/or brightness.
func (m *Manager) SetLED(name, trigger string, brightness int) error {
	if !regexp.MustCompile(`^[A-Za-z0-9_.:-]{1,64}$`).MatchString(name) {
		return fmt.Errorf("LED 名称无效")
	}
	dir := filepath.Join("/sys/class/leds", name)
	if _, err := os.Stat(dir); err != nil {
		return fmt.Errorf("LED 不存在: %s", name)
	}
	if trigger != "" && !regexp.MustCompile(`^[A-Za-z0-9_.:-]{1,64}$`).MatchString(trigger) {
		return fmt.Errorf("触发器名称无效")
	}
	// Capture the current sysfs brightness so a call that only sets the
	// trigger can persist a meaningful value instead of the -1 sentinel.
	curBrightness := -1
	if v, err := strconv.Atoi(strings.TrimSpace(sysinfo.ReadText(filepath.Join(dir, "brightness"), 32))); err == nil && v >= 0 {
		curBrightness = v
	}
	if trigger != "" {
		if err := os.WriteFile(filepath.Join(dir, "trigger"), []byte(trigger), 0o644); err != nil {
			return fmt.Errorf("设置触发器失败: %w", err)
		}
	}
	if brightness >= 0 {
		max := 255
		if v, err := strconv.Atoi(sysinfo.ReadText(filepath.Join(dir, "max_brightness"), 32)); err == nil && v > 0 {
			max = v
		}
		if brightness > max {
			brightness = max
		}
		if err := os.WriteFile(filepath.Join(dir, "brightness"), []byte(strconv.Itoa(brightness)), 0o644); err != nil {
			return fmt.Errorf("设置亮度失败: %w", err)
		}
	}
	if err := m.Update(func(c *config.Config) error {
		if c.LEDs == nil {
			c.LEDs = map[string]config.LEDSetting{}
		}
		// Merge with what was persisted before: "-1" and "" mean "leave
		// unchanged", and storing them verbatim would make the startup
		// restore and the night-schedule recovery clamp the LED to black.
		setting := config.LEDSetting{Trigger: trigger, Brightness: brightness}
		prev := c.LEDs[name]
		if setting.Trigger == "" {
			setting.Trigger = prev.Trigger
			if setting.Trigger == "" {
				setting.Trigger = "none"
			}
		}
		if setting.Brightness < 0 {
			setting.Brightness = prev.Brightness
			if setting.Brightness < 0 {
				setting.Brightness = curBrightness
			}
			if setting.Brightness < 0 {
				setting.Brightness = 0
			}
		}
		c.LEDs[name] = setting
		return nil
	}); err != nil {
		return err
	}
	// A manual edit must not defeat an active night schedule; let the loop
	// re-evaluate the effective state on its next tick.
	m.ledMu.Lock()
	m.ledApplied = false
	m.ledMu.Unlock()
	return nil
}

// ApplyLEDs restores persisted LED settings at startup.
func (m *Manager) ApplyLEDs() {
	for name, s := range m.Config().LEDs {
		if err := m.SetLED(name, s.Trigger, s.Brightness); err != nil {
			m.log.Printf("恢复 LED %s 失败: %v", name, err)
		}
	}
}

// LEDControlStatus is the master switch and night schedule for the LEDs.
type LEDControlStatus struct {
	Off             bool   `json:"off"`
	ScheduleEnabled bool   `json:"schedule_enabled"`
	OffTime         string `json:"off_time"`
	OnTime          string `json:"on_time"`
	ActiveOff       bool   `json:"active_off"`
}

// LEDControl returns the persisted settings and the currently effective state.
func (m *Manager) LEDControl() LEDControlStatus {
	c := m.Config().System
	return LEDControlStatus{
		Off:             c.LEDOff,
		ScheduleEnabled: c.LEDScheduleEnabled,
		OffTime:         c.LEDOffTime,
		OnTime:          c.LEDOnTime,
		ActiveOff:       m.ledDesiredOff(time.Now()),
	}
}

// SetLEDControl saves the master switch and schedule, then applies it now.
func (m *Manager) SetLEDControl(off, scheduleEnabled bool, offTime, onTime string) error {
	offTime = strings.TrimSpace(offTime)
	onTime = strings.TrimSpace(onTime)
	if offTime == "" {
		offTime = "22:00"
	}
	if onTime == "" {
		onTime = "07:00"
	}
	ot, err := time.Parse("15:04", offTime)
	if err != nil {
		return fmt.Errorf("LED 关闭时间格式无效，应为 HH:MM")
	}
	nt, err := time.Parse("15:04", onTime)
	if err != nil {
		return fmt.Errorf("LED 开启时间格式无效，应为 HH:MM")
	}
	offTime = ot.Format("15:04")
	onTime = nt.Format("15:04")
	if err := m.Update(func(c *config.Config) error {
		c.System.LEDOff = off
		c.System.LEDScheduleEnabled = scheduleEnabled
		c.System.LEDOffTime = offTime
		c.System.LEDOnTime = onTime
		return nil
	}); err != nil {
		return err
	}
	m.ledMu.Lock()
	m.ledApplied = false
	m.ledMu.Unlock()
	m.applyLEDSchedule()
	return nil
}

func (m *Manager) ledLoop(ctx context.Context) {
	if !m.slept(5 * time.Second) {
		return
	}
	m.applyLEDSchedule()
	ticker := time.NewTicker(30 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-m.stopCh:
			return
		case <-ticker.C:
			m.applyLEDSchedule()
		}
	}
}

func (m *Manager) applyLEDSchedule() {
	m.ledMu.Lock()
	defer m.ledMu.Unlock()
	desired := m.ledDesiredOff(time.Now())
	if m.ledApplied && m.ledOff == desired {
		return
	}
	m.applyLEDPower(desired)
	m.ledApplied = true
	m.ledOff = desired
}

func (m *Manager) ledDesiredOff(now time.Time) bool {
	c := m.Config().System
	if c.LEDOff {
		return true
	}
	if !c.LEDScheduleEnabled {
		return false
	}
	ot, err := time.Parse("15:04", c.LEDOffTime)
	if err != nil {
		return false
	}
	nt, err := time.Parse("15:04", c.LEDOnTime)
	if err != nil {
		return false
	}
	offMin := ot.Hour()*60 + ot.Minute()
	onMin := nt.Hour()*60 + nt.Minute()
	nowMin := now.Hour()*60 + now.Minute()
	if offMin == onMin {
		return false
	}
	if offMin < onMin {
		return nowMin >= offMin && nowMin < onMin
	}
	// Crosses midnight, e.g. 22:00 -> 07:00.
	return nowMin >= offMin || nowMin < onMin
}

func (m *Manager) applyLEDPower(off bool) {
	leds := m.ListLEDs()
	if off {
		snapshot := map[string]config.LEDSetting{}
		for _, l := range leds {
			if !ledPowerControllable(l) {
				continue
			}
			snapshot[l.Name] = config.LEDSetting{Trigger: l.Trigger, Brightness: l.Brightness}
			if err := writeLEDRaw(l.Name, "none", 0); err != nil {
				m.log.Printf("关闭 LED %s 失败: %v", l.Name, err)
			}
		}
		if len(snapshot) > 0 {
			if err := m.Update(func(c *config.Config) error {
				// Keep the first snapshot: it contains the real on-state even
				// if the daemon restarts during the night.
				if len(c.System.LEDSnapshot) == 0 {
					c.System.LEDSnapshot = snapshot
				}
				return nil
			}); err != nil {
				m.log.Printf("保存 LED 快照失败: %v", err)
			}
		}
		// The visible power/network LEDs on MSM8916 boards are not LED-class devices:
		// openstick-leds drives TLMM gpio6 (red power) and gpio7 (green
		// network). Stop it so it cannot turn the red LED back on, then drive
		// both pins low.
		m.setOpenStickLEDService(false)
		m.setRealStatusLEDs(false)
		m.log.Printf("指示灯已关闭")
		return
	}

	cfg := m.Config()
	snapshot := cfg.System.LEDSnapshot
	for _, l := range leds {
		if !ledPowerControllable(l) {
			continue
		}
		s, ok := snapshot[l.Name]
		if !ok {
			s, ok = cfg.LEDs[l.Name]
		}
		if !ok {
			s = config.LEDSetting{Trigger: "none", Brightness: l.Max}
		}
		trigger := s.Trigger
		if trigger == "" {
			trigger = "none"
		}
		if err := writeLEDRaw(l.Name, trigger, s.Brightness); err != nil {
			m.log.Printf("恢复 LED %s 失败: %v", l.Name, err)
		}
	}
	if len(snapshot) > 0 {
		if err := m.Update(func(c *config.Config) error {
			c.System.LEDSnapshot = nil
			return nil
		}); err != nil {
			m.log.Printf("清理 LED 快照失败: %v", err)
		}
	}
	// Restore the board status service; it drives the real red power LED and
	// the green network LED according to the default route.
	m.setOpenStickLEDService(true)
	m.log.Printf("指示灯已恢复")
}

// setOpenStickLEDService starts or stops the MSM8916 status LED daemon. The
// service is part of the OpenStick base image and controls the real LEDs,
// which are not exposed through /sys/class/leds.
func (m *Manager) setOpenStickLEDService(on bool) {
	if !m.Available("systemctl") {
		return
	}
	action := "stop"
	if on {
		action = "start"
	}
	if _, err := m.Run(context.Background(), 20*time.Second, "systemctl", action, "openstick-leds.service"); err != nil {
		m.log.Printf("%s openstick-leds.service 失败: %v", action, err)
	}
}

func (m *Manager) setRealStatusLEDs(on bool) {
	base := pinctrlBase()
	if base <= 0 {
		return
	}
	for _, n := range []int{base + 6, base + 7} {
		ensureGPIO(n)
		val := "0"
		if on {
			val = "1"
		}
		_ = os.WriteFile(fmt.Sprintf("/sys/class/gpio/gpio%d/value", n), []byte(val), 0o644)
		if on {
			// openstick-leds takes the pins back over; hand them to the
			// kernel so the service is not fighting an exported gpioN.
			_ = os.WriteFile("/sys/class/gpio/unexport", []byte(strconv.Itoa(n)), 0o644)
		}
	}
}

func pinctrlBase() int {
	chips, _ := filepath.Glob("/sys/class/gpio/gpiochip*")
	for _, chip := range chips {
		target, _ := filepath.EvalSymlinks(chip)
		if !strings.Contains(target, "1000000.pinctrl") {
			continue
		}
		if v, err := strconv.Atoi(sysinfo.ReadText(filepath.Join(chip, "base"), 32)); err == nil {
			return v
		}
		// The chip number is NOT the GPIO base (gpiochip896 is often base 0);
		// guessing from the name would export unrelated pins, so treat a
		// missing base file as "unknown" rather than inventing a value.
		return 0
	}
	return 0
}

func ensureGPIO(n int) {
	dir := fmt.Sprintf("/sys/class/gpio/gpio%d", n)
	if _, err := os.Stat(dir); err != nil {
		_ = os.WriteFile("/sys/class/gpio/export", []byte(strconv.Itoa(n)), 0o644)
	}
	_ = os.WriteFile(filepath.Join(dir, "direction"), []byte("out"), 0o644)
}

// ledPowerControllable excludes the eMMC activity LED. Toggling its trigger
// can disturb the storage controller and reboot this kernel; it is not one of
// the user-facing indicator LEDs.
func ledPowerControllable(l LEDInfo) bool {
	return !strings.HasPrefix(l.Name, "mmc")
}

func writeLEDRaw(name, trigger string, brightness int) error {
	if !regexp.MustCompile(`^[A-Za-z0-9_.:-]{1,64}$`).MatchString(name) {
		return fmt.Errorf("LED 名称无效")
	}
	dir := filepath.Join("/sys/class/leds", name)
	if _, err := os.Stat(dir); err != nil {
		return fmt.Errorf("LED 不存在: %s", name)
	}
	if trigger != "" {
		if err := os.WriteFile(filepath.Join(dir, "trigger"), []byte(trigger), 0o644); err != nil {
			return fmt.Errorf("设置触发器失败: %w", err)
		}
	}
	max := 255
	if v, err := strconv.Atoi(sysinfo.ReadText(filepath.Join(dir, "max_brightness"), 32)); err == nil && v > 0 {
		max = v
	}
	if brightness < 0 {
		brightness = 0
	}
	if brightness > max {
		brightness = max
	}
	if err := os.WriteFile(filepath.Join(dir, "brightness"), []byte(strconv.Itoa(brightness)), 0o644); err != nil {
		return fmt.Errorf("设置亮度失败: %w", err)
	}
	return nil
}

// Ping runs a bounded ICMP test.
func (m *Manager) Ping(ctx context.Context, host string, count int) (string, error) {
	host = strings.TrimSpace(host)
	if !netutil.IsValidHost(host) {
		return "", fmt.Errorf("目标地址无效")
	}
	if count < 1 || count > 10 {
		count = 4
	}
	timeout := time.Duration(count)*3*time.Second + 8*time.Second
	// Windows ping uses different flags: -c means "compartment" there and
	// fails with "access denied", while the count/timeout options are -n/-w.
	args := []string{"-c", strconv.Itoa(count), "-W", "2", host}
	if runtime.GOOS == "windows" {
		args = []string{"-n", strconv.Itoa(count), "-w", "2000", host}
	}
	out, err := m.Run(ctx, timeout, "ping", args...)
	if err != nil {
		if out == "" {
			return "", fmt.Errorf("ping 失败: %w", err)
		}
		return out, nil
	}
	return out, nil
}

// DNSLookup resolves a hostname using the system resolver.
func (m *Manager) DNSLookup(ctx context.Context, host string) ([]string, error) {
	if !netutil.IsValidHost(host) {
		return nil, fmt.Errorf("目标地址无效")
	}
	out, err := m.Run(ctx, 10*time.Second, "getent", "ahosts", host)
	if err != nil {
		return nil, fmt.Errorf("解析失败: %w", err)
	}
	var out2 []string
	for _, line := range strings.Split(out, "\n") {
		f := strings.Fields(line)
		if len(f) >= 1 {
			out2 = append(out2, f[0])
		}
	}
	return out2, nil
}
