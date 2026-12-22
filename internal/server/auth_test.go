package server

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func loginCookie(t *testing.T, s *Server) string {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, "/api/login", strings.NewReader(`{"token":"test-only"}`))
	w := httptest.NewRecorder()
	s.handleLogin(w, req)
	cookies := w.Result().Cookies()
	if w.Code != 200 || len(cookies) != 1 || !cookies[0].HttpOnly || cookies[0].Value == s.cfg.Token ||
		cookies[0].Path != "/api/ws" || cookies[0].SameSite != http.SameSiteStrictMode {
		t.Fatal("expected a separate HttpOnly browser session")
	}
	return cookies[0].Name + "=" + cookies[0].Value
}

func TestLoginAndHealth(t *testing.T) {
	s := New(Config{Token: "test-only", KnownDevices: []string{"private-host"}})
	if New(Config{}).authorizedToken("") {
		t.Fatal("empty token enabled")
	}
	req := httptest.NewRequest(http.MethodGet, "/api/ws", nil)
	if s.authorizedRequest(req) {
		t.Fatal("anonymous session accepted")
	}
	req.Header.Set("Cookie", loginCookie(t, s))
	if !s.authorizedRequest(req) || New(s.cfg).authorizedRequest(req) {
		t.Fatal("browser session lifetime")
	}
	w := httptest.NewRecorder()
	s.handleHealth(w, req)
	if strings.Contains(w.Body.String(), "private-host") {
		t.Fatal("health disclosed inventory")
	}
}

func TestRejectUnauthenticatedAccess(t *testing.T) {
	s := New(Config{Token: "test-only"})
	w := httptest.NewRecorder()
	s.handleBrowserWebSocket(w, httptest.NewRequest(http.MethodGet, "/api/ws?token=test-only", nil))
	if w.Code != http.StatusUnauthorized {
		t.Fatal("query token accepted")
	}
	for _, body := range []string{"", "{}", `{"token":"wrong"}`} {
		w = httptest.NewRecorder()
		s.handleLogin(w, httptest.NewRequest(http.MethodPost, "/api/login", strings.NewReader(body)))
		if w.Code != http.StatusUnauthorized || len(w.Result().Cookies()) > 0 {
			t.Fatal("invalid login issued a cookie")
		}
	}
}
