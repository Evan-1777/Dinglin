package push

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"sync"
	"time"

	"dinglin/server/internal/domain"
	"dinglin/server/internal/store"
)

// ErrInvalidFCMToken indicates the device's FCM registration token is no longer valid.
var ErrInvalidFCMToken = errors.New("invalid or unregistered fcm token")

// ErrRelayNotConfigured indicates that no external relay is registered under the requested name.
var ErrRelayNotConfigured = errors.New("push relay not configured")

// ExternalRelay forwards push events to an external channel such as a Feishu bot.
type ExternalRelay interface {
	Name() string
	Send(ctx context.Context, msg EventMessage) error
}

// EventMessage is the normalized push payload routed over WS or FCM.
type EventMessage struct {
	Seq       int64             `json:"seq"`
	EventType string            `json:"event_type"`
	EntityID  string            `json:"entity_id"`
	Priority  string            `json:"priority,omitempty"`
	Title     string            `json:"title,omitempty"`
	Data      json.RawMessage   `json:"data"`
	FCMData   map[string]string `json:"-"`
}

// Transport delivers a push message to a single offline device.
type Transport interface {
	Send(ctx context.Context, device domain.Device, msg EventMessage) error
}

// Dispatcher routes events to online WebSocket clients and falls back to optional FCM for offline devices.
type Dispatcher struct {
	store *store.Store
	hub   *WSHub
	fcm   Transport

	mu     sync.RWMutex
	relays []ExternalRelay
	wg     sync.WaitGroup
	sem    chan struct{}
}

func NewDispatcher(st *store.Store, hub *WSHub, fcm Transport) *Dispatcher {
	return &Dispatcher{store: st, hub: hub, fcm: fcm, sem: make(chan struct{}, 16)}
}

// Broadcast delivers an event to all connected WS sessions and wakes offline FCM devices.
func (d *Dispatcher) Broadcast(ctx context.Context, msg EventMessage) {
	if d == nil {
		return
	}
	// External relays run independently of device delivery, so a device query
	// failure or a slow relay never blocks or skips the bypass fan-out.
	d.dispatchRelays(ctx, msg)

	if d.hub != nil {
		// Always deliver to master-key sessions (e.g. Web admin console).
		d.hub.SendToDevice(MasterSessionKey, msg)
	}

	rows, err := d.store.DB.QueryContext(ctx, `SELECT id, name, platform, fcm_token, has_gms, push_mode FROM devices`)
	if err != nil {
		log.Printf("push broadcast query devices: %v", err)
		return
	}
	var devices []domain.Device
	for rows.Next() {
		var dev domain.Device
		var hasGMS int
		if err := rows.Scan(&dev.ID, &dev.Name, &dev.Platform, &dev.FCMToken, &hasGMS, &dev.PushMode); err == nil {
			dev.HasGMS = hasGMS != 0
			devices = append(devices, dev)
		}
	}
	_ = rows.Close()

	for _, dev := range devices {
		_, _ = d.deliverToDevice(ctx, dev, msg)
	}
}

// SendToDevice sends a message to a specific device and returns the channel used ("ws", "fcm", or "offline").
func (d *Dispatcher) SendToDevice(ctx context.Context, deviceID string, msg EventMessage) (string, error) {
	var dev domain.Device
	var hasGMS int
	err := d.store.DB.QueryRowContext(ctx,
		`SELECT id, name, platform, fcm_token, has_gms, push_mode FROM devices WHERE id = ?`,
		deviceID,
	).Scan(&dev.ID, &dev.Name, &dev.Platform, &dev.FCMToken, &hasGMS, &dev.PushMode)
	if err != nil {
		return "", err
	}
	dev.HasGMS = hasGMS != 0
	return d.deliverToDevice(ctx, dev, msg)
}

func (d *Dispatcher) deliverToDevice(ctx context.Context, dev domain.Device, msg EventMessage) (string, error) {
	if d.hub != nil && d.hub.SendToDevice(dev.ID, msg) {
		return "ws", nil
	}
	if dev.PushMode == domain.PushModeWS || dev.PushMode == domain.PushModeWeb {
		return "offline", nil
	}
	if d.fcm != nil && dev.FCMToken != "" {
		if err := d.fcm.Send(ctx, dev, msg); err != nil {
			if errors.Is(err, ErrInvalidFCMToken) {
				_, _ = d.store.DB.ExecContext(ctx,
					`UPDATE devices SET fcm_token = '', push_mode = CASE WHEN platform = 'web' THEN 'web' ELSE 'ws' END WHERE id = ?`,
					dev.ID,
				)
			}
			return "fcm_error", err
		}
		return "fcm", nil
	}
	return "offline", nil
}

// SetRelays replaces the registered external relays.
func (d *Dispatcher) SetRelays(relays ...ExternalRelay) {
	if d == nil {
		return
	}
	d.mu.Lock()
	defer d.mu.Unlock()
	d.relays = append([]ExternalRelay(nil), relays...)
}

// HasRelay reports whether a relay with the given name is registered.
func (d *Dispatcher) HasRelay(name string) bool {
	if d == nil {
		return false
	}
	d.mu.RLock()
	defer d.mu.RUnlock()
	for _, r := range d.relays {
		if r.Name() == name {
			return true
		}
	}
	return false
}

// TestRelay sends a single message through the named relay synchronously.
func (d *Dispatcher) TestRelay(ctx context.Context, name string, msg EventMessage) error {
	if d == nil {
		return ErrRelayNotConfigured
	}
	d.mu.RLock()
	var target ExternalRelay
	for _, r := range d.relays {
		if r.Name() == name {
			target = r
			break
		}
	}
	d.mu.RUnlock()
	if target == nil {
		return ErrRelayNotConfigured
	}
	return target.Send(ctx, msg)
}

func (d *Dispatcher) dispatchRelays(ctx context.Context, msg EventMessage) {
	d.mu.RLock()
	relays := d.relays
	d.mu.RUnlock()
	if len(relays) == 0 {
		return
	}
	for _, relay := range relays {
		select {
		case d.sem <- struct{}{}:
		default:
			log.Printf("push relay %s skipped: queue full", relay.Name())
			continue
		}
		sendCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
		d.wg.Add(1)
		go func(r ExternalRelay) {
			defer d.wg.Done()
			defer func() { <-d.sem; cancel() }()
			if err := r.Send(sendCtx, msg); err != nil {
				log.Printf("push relay %s failed: %v", r.Name(), err)
			}
		}(relay)
	}
}

// Wait blocks until all in-flight relay deliveries finish.
func (d *Dispatcher) Wait() {
	d.WaitContext(context.Background())
}

// WaitContext waits for in-flight relay deliveries or the context deadline.
func (d *Dispatcher) WaitContext(ctx context.Context) {
	if d == nil {
		return
	}
	done := make(chan struct{})
	go func() {
		d.wg.Wait()
		close(done)
	}()
	select {
	case <-done:
	case <-ctx.Done():
	}
}
