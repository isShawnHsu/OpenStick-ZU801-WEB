package server

import (
	"context"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"msm8916d/internal/config"
	"msm8916d/internal/state"
	"msm8916d/internal/svc"
)

// pinDigits matches digit runs long enough to be a PIN or PUK. Journal entries
// are masked with it so an unlock failure can be diagnosed without storing the
// secret.
var pinDigits = regexp.MustCompile(`\d{4,}`)

func redactDigits(s string) string {
	return pinDigits.ReplaceAllString(s, "****")
}

type dashboard struct {
	Time     int64             `json:"time"`
	System   *svc.SystemInfo   `json:"system"`
	Modem    *svc.ModemStatus  `json:"modem"`
	Wifi     *svc.WifiStatus   `json:"wifi"`
	Bridge   *svc.BridgeStatus `json:"bridge"`
	Traffic  *svc.TrafficStats `json:"traffic"`
	Clients  []svc.Client      `json:"clients"`
	Network  *svc.NetworkInfo  `json:"network"`
	Language string            `json:"language"`
	Version  string            `json:"version"`
}

func (s *Server) apiStatus(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	var (
		wg      sync.WaitGroup
		system  *svc.SystemInfo
		modem   *svc.ModemStatus
		wifi    *svc.WifiStatus
		bridge  *svc.BridgeStatus
		traffic *svc.TrafficStats
		clients []svc.Client
		network *svc.NetworkInfo
	)
	wg.Add(7)
	go func() { defer wg.Done(); system = s.m.SystemInfo(ctx) }()
	go func() { defer wg.Done(); modem = s.m.ModemStatus(ctx) }()
	go func() { defer wg.Done(); wifi = s.m.WifiStatus(ctx) }()
	go func() { defer wg.Done(); bridge = s.m.BridgeStatus(ctx) }()
	go func() { defer wg.Done(); traffic = s.m.TrafficStats(ctx) }()
	go func() { defer wg.Done(); clients = s.m.Clients(ctx) }()
	go func() { defer wg.Done(); network = s.m.Network(ctx) }()
	wg.Wait()
	cfg := s.m.Config()
	ok(w, dashboard{
		Time:     time.Now().Unix(),
		System:   system,
		Modem:    modem,
		Wifi:     wifi,
		Bridge:   bridge,
		Traffic:  traffic,
		Clients:  clients,
		Network:  network,
		Language: cfg.Language,
		Version:  s.sessionPayload(nil).Version,
	})
}

func (s *Server) apiModem(w http.ResponseWriter, r *http.Request) {
	cfg := s.m.Config()
	ok(w, map[string]any{
		"status":             s.m.ModemStatus(r.Context()),
		"profiles":           cfg.Modem.Profiles,
		"active_profile":     cfg.Modem.ActiveProfile,
		"allowed_modes":      cfg.Modem.AllowedModes,
		"allow_roaming":      cfg.Modem.AllowRoaming,
		"ip_type":            cfg.Modem.IPType,
		"interface":          cfg.Modem.Interface,
		"connection_manager": cfg.Modem.ConnectionManager,
		"flight_mode":        cfg.Modem.FlightMode,
	})
}

func (s *Server) apiModemConnect(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Profile string `json:"profile"`
	}
	if err := decodeJSON(r, &body); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	// The dial is a minutes-long chain of mmcli commands; it must survive
	// the browser hanging up mid-request, or the modem would be left half
	// connected with no one waiting for it.
	if err := s.m.ConnectAPN(context.WithoutCancel(r.Context()), body.Profile); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ok(w, s.m.ModemStatus(r.Context()))
}

func (s *Server) apiModemDisconnect(w http.ResponseWriter, r *http.Request) {
	if err := s.m.DisconnectAPN(r.Context()); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ok(w, s.m.ModemStatus(r.Context()))
}

func (s *Server) apiAPNSave(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Profile  config.APNProfile `json:"profile"`
		Activate bool              `json:"activate"`
	}
	if err := decodeJSON(r, &body); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	id, err := s.m.SaveAPN(body.Profile, body.Activate)
	if err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	resp := map[string]any{
		"profiles":   s.m.Config().Modem.Profiles,
		"profile_id": id,
		"connected":  false,
	}
	// "激活并连接" must actually dial after storing the profile. A dial
	// failure is reported separately so the UI can tell the user that the
	// profile itself was saved successfully.
	if body.Activate {
		if err := s.m.ConnectAPN(context.WithoutCancel(r.Context()), id); err != nil {
			resp["connect_error"] = err.Error()
		} else {
			resp["connected"] = true
		}
	}
	ok(w, resp)
}

func (s *Server) apiAPNDelete(w http.ResponseWriter, r *http.Request) {
	if err := s.m.DeleteAPN(r.PathValue("id")); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ok(w, s.m.Config().Modem.Profiles)
}

func (s *Server) apiAPNActivate(w http.ResponseWriter, r *http.Request) {
	if err := s.m.ActivateAPN(r.PathValue("id")); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ok(w, map[string]any{"active_profile": s.m.Config().Modem.ActiveProfile})
}

func (s *Server) apiModemModes(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Modes string `json:"modes"`
	}
	if err := decodeJSON(r, &body); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := s.m.SetAllowedModes(r.Context(), body.Modes); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ok(w, s.m.ModemStatus(r.Context()))
}

func (s *Server) apiModemScan(w http.ResponseWriter, r *http.Request) {
	ops, err := s.m.ScanOperators(r.Context())
	if err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ok(w, ops)
}

func (s *Server) apiModemRegister(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Code string `json:"code"`
	}
	if err := decodeJSON(r, &body); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := s.m.RegisterOperator(r.Context(), strings.TrimSpace(body.Code)); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ok(w, s.m.ModemStatus(r.Context()))
}

func (s *Server) apiUSSD(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Action string `json:"action"`
		Code   string `json:"code"`
	}
	if err := decodeJSON(r, &body); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	out, err := s.m.USSD(r.Context(), body.Action, body.Code)
	if err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ok(w, map[string]string{"output": out})
}

func (s *Server) apiSIMPin(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Kind string `json:"kind"`
		Pin  string `json:"pin"`
		PUK  string `json:"puk"`
	}
	if err := decodeJSON(r, &body); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := s.m.SetSIMPin(r.Context(), body.Kind, body.Pin, body.PUK); err != nil {
		// Log the reason so a failed unlock can be diagnosed from the journal,
		// with any digit run masked in case the tool echoed the value back.
		s.m.Logger().Printf("SIM 解锁失败: %s", redactDigits(err.Error()))
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ok(w, s.m.ModemStatus(r.Context()))
}

func (s *Server) apiModemReset(w http.ResponseWriter, r *http.Request) {
	if err := s.m.ResetModem(r.Context()); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ok(w, map[string]bool{"resetting": true})
}

// apiModemFlight toggles flight mode: the cellular radio is powered down while
// WiFi keeps running. Leaving flight mode restores the cellular-data state that
// was active when flight mode was entered.
func (s *Server) apiModemFlight(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Enable *bool `json:"enable"`
	}
	if err := decodeJSON(r, &body); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	if body.Enable == nil {
		fail(w, http.StatusBadRequest, "缺少 enable 参数")
		return
	}
	if err := s.m.SetFlightMode(r.Context(), *body.Enable); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ok(w, s.m.ModemStatus(r.Context()))
}

// ---------------------------------------------------------------- SMS

func (s *Server) apiSMSList(w http.ResponseWriter, r *http.Request) {
	list, err := s.m.ListSMS(r.Context())
	if err != nil {
		code, reason := s.m.SMSUnavailable(r.Context())
		if reason == "" && strings.Contains(strings.ToLower(err.Error()), "not enabled") {
			code = "not_ready"
			reason = "蜂窝模块尚未就绪，请稍后重试"
		}
		if reason != "" {
			// Keep the page usable (forwarding settings still load) and
			// explain the missing prerequisite instead of showing a raw
			// mmcli error.
			ok(w, map[string]any{
				"messages":    []svc.SMS{},
				"unread":      0,
				"available":   false,
				"reason_code": code,
				"reason":      reason,
				"forward":     s.m.Config().SMS,
			})
			return
		}
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	unread := 0
	for _, m := range list {
		if !m.Read {
			unread++
		}
	}
	resp := map[string]any{"messages": list, "unread": unread, "available": true, "forward": s.m.Config().SMS}
	// A PS-only modem can list messages but can never receive or send them
	// over LTE, so surface the reason even on the success path.
	if code, reason := s.m.SMSUnavailable(r.Context()); code != "" {
		resp["available"] = false
		resp["reason_code"] = code
		resp["reason"] = reason
	}
	ok(w, resp)
}

func (s *Server) apiSMSGet(w http.ResponseWriter, r *http.Request) {
	msg, err := s.m.GetSMS(r.Context(), r.PathValue("id"))
	if err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ok(w, msg)
}

func (s *Server) apiSMSSend(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Number string `json:"number"`
		Text   string `json:"text"`
	}
	if err := decodeJSON(r, &body); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	id, err := s.m.SendSMS(r.Context(), body.Number, body.Text)
	if err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ok(w, map[string]string{"id": id})
}

func (s *Server) apiSMSRead(w http.ResponseWriter, r *http.Request) {
	var body struct {
		IDs []string `json:"ids"`
		All bool     `json:"all"`
	}
	if err := decodeJSON(r, &body); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	if body.All {
		list, err := s.m.ListSMS(r.Context())
		if err != nil {
			fail(w, http.StatusBadRequest, err.Error())
			return
		}
		for _, m := range list {
			body.IDs = append(body.IDs, m.ID)
		}
	}
	s.m.MarkSMSRead(body.IDs)
	ok(w, map[string]bool{"saved": true})
}

func (s *Server) apiSMSDelete(w http.ResponseWriter, r *http.Request) {
	if err := s.m.DeleteSMS(r.Context(), r.PathValue("id")); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ok(w, map[string]bool{"deleted": true})
}

func (s *Server) apiSMSDeleteAll(w http.ResponseWriter, r *http.Request) {
	if r.URL.Query().Get("confirm") != "yes" {
		fail(w, http.StatusBadRequest, "请确认删除全部短信")
		return
	}
	if err := s.m.DeleteAllSMS(r.Context()); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ok(w, map[string]bool{"deleted": true})
}

func (s *Server) apiSMSForwardGet(w http.ResponseWriter, r *http.Request) {
	ok(w, s.m.Config().SMS)
}

func (s *Server) apiSMSForwardSave(w http.ResponseWriter, r *http.Request) {
	var body config.SMSConfig
	if err := decodeJSON(r, &body); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := s.m.SetSMSForwardConfig(body); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ok(w, map[string]any{"saved": true, "forward": s.m.Config().SMS})
}

func (s *Server) apiSMSForwardTest(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Provider config.SMSForwardTarget `json:"provider"`
	}
	if err := decodeJSON(r, &body); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := s.m.TestSMSForward(r.Context(), body.Provider); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ok(w, map[string]bool{"sent": true})
}

// ---------------------------------------------------------------- WiFi

func (s *Server) apiWifi(w http.ResponseWriter, r *http.Request) {
	cfg := s.m.Config()
	ok(w, map[string]any{
		"status": s.m.WifiStatus(r.Context()),
		"config": cfg.Wifi,
	})
}

func (s *Server) apiWifiSave(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Backend      string `json:"backend"`
		Interface    string `json:"interface"`
		Connection   string `json:"connection"`
		SSID         string `json:"ssid"`
		Password     string `json:"password"`
		Security     string `json:"security"`
		Band         string `json:"band"`
		Channel      int    `json:"channel"`
		Hidden       bool   `json:"hidden"`
		MaxClients   int    `json:"max_clients"`
		Country      string `json:"country"`
		ApplyOnStart bool   `json:"apply_on_start"`
	}
	if err := decodeJSON(r, &body); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	err := s.m.Update(func(c *config.Config) error {
		if body.Backend != "" {
			c.Wifi.Backend = body.Backend
		}
		if strings.TrimSpace(body.Interface) != "" {
			c.Wifi.Interface = strings.TrimSpace(body.Interface)
		}
		c.Wifi.Connection = strings.TrimSpace(body.Connection)
		if body.SSID != "" {
			c.Wifi.SSID = body.SSID
		}
		if body.Password != "" {
			c.Wifi.Password = body.Password
		}
		if body.Security != "" {
			c.Wifi.Security = body.Security
		}
		if body.Band != "" {
			c.Wifi.Band = body.Band
		}
		c.Wifi.Channel = body.Channel
		c.Wifi.Hidden = body.Hidden
		if body.MaxClients > 0 {
			c.Wifi.MaxClients = body.MaxClients
		}
		c.Wifi.Country = body.Country
		c.Wifi.ApplyOnStart = body.ApplyOnStart
		return nil
	})
	if err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	s.m.ResumeAutoBridge()
	if err := s.m.ApplyWifi(r.Context()); err != nil {
		fail(w, http.StatusBadRequest, "配置已保存，但应用失败: "+err.Error())
		return
	}
	ok(w, s.m.WifiStatus(r.Context()))
}

func (s *Server) apiWifiRestart(w http.ResponseWriter, r *http.Request) {
	if err := s.m.StartWifi(r.Context()); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ok(w, s.m.WifiStatus(r.Context()))
}

func (s *Server) apiWifiStop(w http.ResponseWriter, r *http.Request) {
	if err := s.m.StopWifi(r.Context()); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ok(w, map[string]bool{"stopped": true})
}

func (s *Server) apiWifiScan(w http.ResponseWriter, r *http.Request) {
	list, err := s.m.ScanWifi(r.Context())
	if err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ok(w, list)
}

// ---------------------------------------------------------------- bridge

func (s *Server) apiBridge(w http.ResponseWriter, r *http.Request) {
	ok(w, map[string]any{
		"status": s.m.BridgeStatus(r.Context()),
		"config": s.m.Config().Wifi.Bridge,
	})
}

func (s *Server) apiBridgeSave(w http.ResponseWriter, r *http.Request) {
	var body config.BridgeConfig
	if err := decodeJSON(r, &body); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	err := s.m.Update(func(c *config.Config) error {
		old := c.Wifi.Bridge
		if body.UpstreamPassword == "" && body.UpstreamSSID == old.UpstreamSSID {
			body.UpstreamPassword = old.UpstreamPassword
		}
		if body.UpstreamConnection == "" {
			body.UpstreamConnection = old.UpstreamConnection
		}
		if body.UpstreamSecurity == "" {
			body.UpstreamSecurity = old.UpstreamSecurity
		}
		if body.RouteMetric == 0 {
			body.RouteMetric = old.RouteMetric
		}
		if body.APInterface == "" {
			body.APInterface = old.APInterface
		}
		if body.USBConnection == "" {
			body.USBConnection = old.USBConnection
		}
		body.Enabled = old.Enabled
		body.PreviousAPConnection = old.PreviousAPConnection
		c.Wifi.Bridge = body
		return nil
	})
	if err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	// A running bridge is restarted so the saved settings take effect at once.
	// The switch is a minutes-long chain of commands; it must survive the
	// browser hanging up mid-request, or the teardown would land halfway and
	// leave the device with neither hotspot nor bridge.
	applied := false
	applyErr := ""
	if s.m.BridgeActive() {
		if err := s.m.RestartBridge(context.WithoutCancel(r.Context())); err != nil {
			applyErr = err.Error()
		} else {
			applied = true
		}
	}
	ok(w, map[string]any{
		"config":      s.m.Config().Wifi.Bridge,
		"applied":     applied,
		"apply_error": applyErr,
	})
}

func (s *Server) apiBridgeEnable(w http.ResponseWriter, r *http.Request) {
	if s.m.CellularDataActive(r.Context()) {
		fail(w, http.StatusBadRequest, "蜂窝数据已开启，请先关闭流量再启用桥接")
		return
	}
	s.m.AllowBridgeRetry()
	s.m.ResumeAutoBridge()
	// Same reasoning as apiBridgeSave: the switch must survive a client
	// hang-up so it can always run its rollback path.
	if err := s.m.EnableBridge(context.WithoutCancel(r.Context())); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ok(w, s.m.BridgeStatus(r.Context()))
}

func (s *Server) apiBridgeDisable(w http.ResponseWriter, r *http.Request) {
	// Send a complete response before switching wlan0 away from the upstream.
	// Clients connected through the sharing path otherwise lose the reply and
	// an intermediate proxy can report 502. Content-Length lets the client
	// finish the request before the handler waits for the network switch.
	body := []byte("{\"ok\":true,\"data\":{\"stopping\":true}}\n")
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Content-Length", strconv.Itoa(len(body)))
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(body)
	if f, ok := w.(http.Flusher); ok {
		f.Flush()
	}
	// The operator explicitly turned sharing off: pause the automatic state
	// machine first, otherwise the 30 second tick re-enables the bridge right
	// after (Auto is on by default) and the click only buys a short pause.
	s.m.SuppressAutoBridge()
	time.Sleep(1200 * time.Millisecond)
	if err := s.m.DisableBridge(context.WithoutCancel(r.Context())); err != nil {
		// The response has already been sent; the manager logs the details.
		return
	}
}

func (s *Server) apiBridgeScan(w http.ResponseWriter, r *http.Request) {
	list, err := s.m.BridgeScan(r.Context())
	if err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ok(w, list)
}

func (s *Server) apiBridgePortal(w http.ResponseWriter, r *http.Request) {
	ok(w, s.m.ProbePortal(r.Context()))
}

// ---------------------------------------------------------------- clients

func (s *Server) apiClients(w http.ResponseWriter, r *http.Request) {
	ok(w, map[string]any{
		"clients": s.m.Clients(r.Context()),
		"blocked": s.m.Store().Blocked(),
	})
}

func (s *Server) apiClientBlock(w http.ResponseWriter, r *http.Request) {
	var body struct {
		MAC string `json:"mac"`
	}
	if err := decodeJSON(r, &body); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := s.m.BlockClient(r.Context(), body.MAC); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ok(w, s.m.Store().Blocked())
}

func (s *Server) apiClientUnblock(w http.ResponseWriter, r *http.Request) {
	var body struct {
		MAC string `json:"mac"`
	}
	if err := decodeJSON(r, &body); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := s.m.UnblockClient(r.Context(), body.MAC); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ok(w, s.m.Store().Blocked())
}

func (s *Server) apiClientRename(w http.ResponseWriter, r *http.Request) {
	var body struct {
		MAC  string `json:"mac"`
		Name string `json:"name"`
	}
	if err := decodeJSON(r, &body); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := s.m.RenameClient(body.MAC, body.Name); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ok(w, map[string]bool{"saved": true})
}

func (s *Server) apiClientsForget(w http.ResponseWriter, r *http.Request) {
	s.m.ClearClientHistory(r.Context())
	ok(w, map[string]bool{"cleared": true})
}

// ---------------------------------------------------------------- LAN

func (s *Server) apiLAN(w http.ResponseWriter, r *http.Request) {
	ok(w, s.m.Config().LAN)
}

func (s *Server) apiLANSave(w http.ResponseWriter, r *http.Request) {
	var body config.LANConfig
	if err := decodeJSON(r, &body); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	err := s.m.Update(func(c *config.Config) error {
		c.LAN = body
		return nil
	})
	if err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := s.m.ApplyWifi(r.Context()); err != nil {
		fail(w, http.StatusBadRequest, "配置已保存，但应用失败: "+err.Error())
		return
	}
	ok(w, s.m.Config().LAN)
}

// ---------------------------------------------------------------- traffic

func (s *Server) apiTraffic(w http.ResponseWriter, r *http.Request) {
	ok(w, s.m.TrafficStats(r.Context()))
}

func (s *Server) apiTrafficSave(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Interface    string `json:"interface"`
		QuotaBytes   int64  `json:"quota_bytes"`
		ResetDay     int    `json:"reset_day"`
		EnforceQuota bool   `json:"enforce_quota"`
	}
	if err := decodeJSON(r, &body); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := s.m.SetTrafficConfig(body.Interface, body.QuotaBytes, body.ResetDay, body.EnforceQuota); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ok(w, s.m.TrafficStats(r.Context()))
}

func (s *Server) apiTrafficReset(w http.ResponseWriter, r *http.Request) {
	s.m.ResetTraffic()
	ok(w, s.m.TrafficStats(r.Context()))
}

// apiTrafficUnblock lifts the quota cap for the current billing period.
func (s *Server) apiTrafficUnblock(w http.ResponseWriter, r *http.Request) {
	s.m.UnblockQuota()
	ok(w, s.m.TrafficStats(r.Context()))
}

func (s *Server) apiTrafficLifetime(w http.ResponseWriter, r *http.Request) {
	s.m.ResetLifetime()
	ok(w, s.m.TrafficStats(r.Context()))
}

// apiFrpc returns the frpc service state and its TOML config.
func (s *Server) apiFrpc(w http.ResponseWriter, r *http.Request) {
	text, err := s.m.FrpcRawConfig()
	if err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ok(w, map[string]any{"status": s.m.FrpcStatus(r.Context()), "config": text})
}

// apiFrpcConfigSave validates and installs a hand-edited frpc.toml.
func (s *Server) apiFrpcConfigSave(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Config string `json:"config"`
	}
	if err := decodeJSON(r, &body); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := s.m.SaveFrpcRawConfig(r.Context(), body.Config); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ok(w, s.m.FrpcStatus(r.Context()))
}

// ---------------------------------------------------------------- vpn

func (s *Server) apiVPN(w http.ResponseWriter, r *http.Request) {
	ok(w, s.m.VPNStatus(r.Context()))
}

func (s *Server) apiVPNAddNode(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Link string       `json:"link"`
		Node *vpnNodeBody `json:"node"`
	}
	if err := decodeJSON(r, &body); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	if body.Node != nil {
		node, err := s.m.AddVPNNodeManual(r.Context(), body.Node.toNode())
		if err != nil {
			fail(w, http.StatusBadRequest, err.Error())
			return
		}
		ok(w, node)
		return
	}
	node, err := s.m.AddVPNNode(r.Context(), body.Link)
	if err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ok(w, node)
}

func (s *Server) apiVPNAdoptNode(w http.ResponseWriter, r *http.Request) {
	node, err := s.m.AdoptVPNNode(r.Context())
	if err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ok(w, node)
}

// apiVPNNodeGet returns one node with its credential so the form can edit it.
func (s *Server) apiVPNNodeGet(w http.ResponseWriter, r *http.Request) {
	node, err := s.m.VPNNodeByID(r.URL.Query().Get("id"))
	if err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ok(w, node)
}

type vpnNodeBody struct {
	Name     string `json:"name"`
	Protocol string `json:"protocol"`
	Address  string `json:"address"`
	Port     int    `json:"port"`
	UUID     string `json:"uuid"`
	AlterID  int    `json:"alter_id"`
	Security string `json:"security"`
	Network  string `json:"network"`
	Path     string `json:"path"`
	Host     string `json:"host"`
	TLS      bool   `json:"tls"`
	SNI      string `json:"sni"`
	Flow     string `json:"flow"`
	PBK      string `json:"reality_pbk"`
	SID      string `json:"reality_sid"`
	SPX      string `json:"reality_spider_x"`
}

func (b vpnNodeBody) toNode() state.VPNNode {
	return state.VPNNode{
		Name:             b.Name,
		Protocol:         b.Protocol,
		Address:          b.Address,
		Port:             b.Port,
		UUID:             b.UUID,
		AlterID:          b.AlterID,
		Security:         b.Security,
		Network:          b.Network,
		Path:             b.Path,
		Host:             b.Host,
		TLS:              b.TLS,
		SNI:              b.SNI,
		Flow:             b.Flow,
		RealityPublicKey: b.PBK,
		RealityShortID:   b.SID,
		RealitySpiderX:   b.SPX,
	}
}

func (s *Server) apiVPNUpdateNode(w http.ResponseWriter, r *http.Request) {
	var body struct {
		ID   string      `json:"id"`
		Node vpnNodeBody `json:"node"`
	}
	if err := decodeJSON(r, &body); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := s.m.UpdateVPNNode(r.Context(), body.ID, body.Node.toNode()); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ok(w, s.m.VPNStatus(r.Context()))
}

func (s *Server) apiVPNDeleteNode(w http.ResponseWriter, r *http.Request) {
	var body struct {
		ID string `json:"id"`
	}
	if err := decodeJSON(r, &body); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := s.m.DeleteVPNNode(r.Context(), body.ID); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ok(w, s.m.VPNStatus(r.Context()))
}

func (s *Server) apiVPNSelectNode(w http.ResponseWriter, r *http.Request) {
	var body struct {
		ID string `json:"id"`
	}
	if err := decodeJSON(r, &body); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := s.m.SelectVPNNode(r.Context(), body.ID); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ok(w, s.m.VPNStatus(r.Context()))
}

func (s *Server) apiVPNControl(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Action string `json:"action"`
	}
	if err := decodeJSON(r, &body); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := s.m.ControlVPN(r.Context(), body.Action); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ok(w, s.m.VPNStatus(r.Context()))
}

func (s *Server) apiVPNConfig(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Binary          string `json:"binary"`
		ConfigPath      string `json:"config_path"`
		LogPath         string `json:"log_path"`
		SocksPort       int    `json:"socks_port"`
		HTTPPort        int    `json:"http_port"`
		AllowLAN        bool   `json:"allow_lan"`
		RoutingMode     string `json:"routing_mode"`
		Transparent     bool   `json:"transparent"`
		TransparentPort int    `json:"transparent_port"`
	}
	if err := decodeJSON(r, &body); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := s.m.SetVPNConfig(r.Context(), body.Binary, body.ConfigPath, body.LogPath, body.SocksPort, body.HTTPPort, body.AllowLAN, body.RoutingMode, body.Transparent, body.TransparentPort); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ok(w, s.m.VPNStatus(r.Context()))
}

// apiVPNGeoSync starts a background geo download; the page polls the status.
func (s *Server) apiVPNGeoSync(w http.ResponseWriter, r *http.Request) {
	if err := s.m.StartVPNGeoSync(); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ok(w, s.m.VPNGeoState())
}

// apiVPNGeoStatus reports geo sync progress and its step-by-step log.
func (s *Server) apiVPNGeoStatus(w http.ResponseWriter, r *http.Request) {
	ok(w, s.m.VPNGeoState())
}

// apiVPNCertFix 自动补齐当前节点的中间证书。
func (s *Server) apiVPNCertFix(w http.ResponseWriter, r *http.Request) {
	res, err := s.m.VPNCertFix(r.Context())
	if err != nil {
		if res != nil {
			ok(w, map[string]any{"result": res, "error": err.Error()})
			return
		}
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ok(w, map[string]any{
		"result": res,
		"status": s.m.VPNStatus(r.Context()),
	})
}

// apiVPNTest checks the tunnel end to end and reports the exit IP.
func (s *Server) apiVPNTest(w http.ResponseWriter, r *http.Request) {
	ok(w, s.m.VPNTest(r.Context()))
}

// apiVPNRaw returns or replaces the full v2ray config file, so a config copied
// from v2rayN (routing rules, DNS, multiple outbounds) can be managed here.
func (s *Server) apiVPNRaw(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodGet {
		text, err := s.m.VPNRawConfig()
		if err != nil {
			fail(w, http.StatusBadRequest, err.Error())
			return
		}
		ok(w, map[string]string{"config": text})
		return
	}
	var body struct {
		Config string `json:"config"`
	}
	if err := decodeJSON(r, &body); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := s.m.SaveVPNRawConfig(r.Context(), body.Config); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ok(w, s.m.VPNStatus(r.Context()))
}

func (s *Server) apiVPNLogs(w http.ResponseWriter, r *http.Request) {
	lines, _ := strconv.Atoi(r.URL.Query().Get("lines"))
	text, err := s.m.VPNLogs(lines)
	if err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ok(w, map[string]string{"logs": text})
}

// ---------------------------------------------------------------- system

func (s *Server) apiSystem(w http.ResponseWriter, r *http.Request) {
	ok(w, s.m.SystemInfo(r.Context()))
}

func (s *Server) apiLogs(w http.ResponseWriter, r *http.Request) {
	lines, _ := strconv.Atoi(r.URL.Query().Get("lines"))
	unit := r.URL.Query().Get("unit")
	text, err := s.m.Logs(r.Context(), lines, unit)
	if err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ok(w, map[string]string{"logs": text})
}

func (s *Server) apiFrpcLog(w http.ResponseWriter, r *http.Request) {
	lines, _ := strconv.Atoi(r.URL.Query().Get("lines"))
	path := s.m.Config().System.FrpcLogPath
	text, err := s.m.ReadLogFile(path, lines)
	if err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ok(w, map[string]string{"path": path, "logs": text})
}

// apiFrpcRestart restarts the frpc unit from the system page.
func (s *Server) apiFrpcRestart(w http.ResponseWriter, r *http.Request) {
	if err := s.m.RestartFrpc(r.Context()); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ok(w, map[string]bool{"restarted": true, "active": s.m.FrpcActive(r.Context())})
}

func (s *Server) apiFrpcLogSave(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Path string `json:"path"`
	}
	if err := decodeJSON(r, &body); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := s.m.SetFrpcLogPath(body.Path); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ok(w, map[string]string{"path": s.m.Config().System.FrpcLogPath})
}

func (s *Server) apiLEDs(w http.ResponseWriter, r *http.Request) {
	ok(w, s.m.ListLEDs())
}

func (s *Server) apiLEDSet(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Name       string `json:"name"`
		Trigger    string `json:"trigger"`
		Brightness *int   `json:"brightness"`
	}
	if err := decodeJSON(r, &body); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	b := -1
	if body.Brightness != nil {
		b = *body.Brightness
	}
	if err := s.m.SetLED(body.Name, body.Trigger, b); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ok(w, s.m.ListLEDs())
}

func (s *Server) apiLEDControl(w http.ResponseWriter, r *http.Request) {
	ok(w, s.m.LEDControl())
}

func (s *Server) apiLEDControlSave(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Off             bool   `json:"off"`
		ScheduleEnabled bool   `json:"schedule_enabled"`
		OffTime         string `json:"off_time"`
		OnTime          string `json:"on_time"`
	}
	if err := decodeJSON(r, &body); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := s.m.SetLEDControl(body.Off, body.ScheduleEnabled, body.OffTime, body.OnTime); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ok(w, s.m.LEDControl())
}

func (s *Server) apiPassword(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Old string `json:"old"`
		New string `json:"new"`
	}
	if err := decodeJSON(r, &body); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := s.m.ChangePassword(body.Old, body.New); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	if sess := sessionFromContext(r); sess != nil {
		s.sessions.DeleteOthers(sess.Token)
	}
	ok(w, map[string]bool{"changed": true})
}

func (s *Server) apiLanguage(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Language string `json:"language"`
	}
	if err := decodeJSON(r, &body); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := s.m.SetLanguage(body.Language); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ok(w, map[string]string{"language": body.Language})
}

func (s *Server) apiAdminUser(w http.ResponseWriter, r *http.Request) {
	var body struct {
		User string `json:"user"`
	}
	if err := decodeJSON(r, &body); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := s.m.SetAdminUser(body.User); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ok(w, map[string]string{"user": s.m.Config().AdminUser})
}

func (s *Server) apiSessionHours(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Hours int `json:"hours"`
	}
	if err := decodeJSON(r, &body); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := s.m.SetSessionHours(body.Hours); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	// Keep the live session store in sync; otherwise the new value only
	// applies after a restart while the operator believes it is active.
	ttl := time.Duration(s.m.Config().SessionHours) * time.Hour
	s.sessions.UpdateTTL(ttl)
	ok(w, map[string]int{"hours": s.m.Config().SessionHours})
}

func (s *Server) apiReboot(w http.ResponseWriter, r *http.Request) {
	ok(w, map[string]bool{"restarting": true})
	go func() {
		time.Sleep(1500 * time.Millisecond)
		if err := s.m.Reboot(context.Background()); err != nil {
			s.log.Printf("重启失败: %v", err)
		}
	}()
}

func (s *Server) apiPoweroff(w http.ResponseWriter, r *http.Request) {
	ok(w, map[string]bool{"powering_off": true})
	go func() {
		time.Sleep(1500 * time.Millisecond)
		if err := s.m.Poweroff(context.Background()); err != nil {
			s.log.Printf("关机失败: %v", err)
		}
	}()
}

func (s *Server) apiFactoryReset(w http.ResponseWriter, r *http.Request) {
	var body struct {
		KeepPassword *bool `json:"keep_password"`
	}
	if err := decodeJSON(r, &body); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	keep := true
	if body.KeepPassword != nil {
		keep = *body.KeepPassword
	}
	if err := s.m.FactoryReset(r.Context(), keep); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	if !keep {
		s.sessions.DeleteOthers("")
	}
	ok(w, map[string]bool{"reset": true, "keep_password": keep})
}

func (s *Server) apiPing(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Host  string `json:"host"`
		Count int    `json:"count"`
	}
	if err := decodeJSON(r, &body); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	out, err := s.m.Ping(r.Context(), body.Host, body.Count)
	if err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ok(w, map[string]string{"output": out})
}

func (s *Server) apiDNS(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Host string `json:"host"`
	}
	if err := decodeJSON(r, &body); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	addrs, err := s.m.DNSLookup(r.Context(), body.Host)
	if err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ok(w, map[string]any{"addresses": addrs})
}

var _ = strconv.Itoa
