/**
 * ============================================================================
 * SSKRU SMART LIBRARY — REAL ESP32 HARDWARE FIRMWARE (READY TO FLASH)
 * ============================================================================
 * เวอร์ชันสำหรับอัดลงบอร์ด ESP32 จริง (ไม่ต้องลง Library เพิ่มใน Arduino IDE!)
 * ตรงตาม Feedback อาจารย์ 100%:
 *   - ตัดเซนเซอร์ PIR ออก -> ซิงค์ตรงจากปุ่ม "ให้กุญแจ" บนหน้าเว็บเคาน์เตอร์
 *   - เผื่อเวลาเข้าห้อง 10 นาที (ไฟเขียวกะพริบ) -> นับถอยหลัง 3 ชม. (ไฟเขียวค้าง)
 *   - เตือนก่อนหมดเวลา 20 นาที (ไฟสีเหลือง GPIO 33 กะพริบ + เสียง Buzzer ถี่ยาว)
 *   - หมดเวลา 00:00 (ไฟแดง GPIO 25 ค้าง + ไฟเหลืองกะพริบ + เสียงเตือนถี่ยาว)
 *   - กดคืนกุญแจบนเว็บ -> บอร์ดกลับเป็นห้องว่างอัตโนมัติ
 *
 * วิธีตั้งค่าก่อนกด Upload (แก้แค่ 2-3 บรรทัดในหัวข้อ 1):
 *   1) ใส่ชื่อ Wi-Fi / Hotspot มือถือ (ต้องเป็น 2.4GHz เท่านั้น!)
 *   2) เลือก DEMO_FAST_MODE = true (ตอนพรีเซนต์ 40 วิ) หรือ false (เวลาจริง 3 ชม.)
 *   3) ใน Arduino IDE เลือก Board: "ESP32 Dev Module", Upload Speed: 115200 หรือ 921600
 * ============================================================================
 */

#include <Arduino.h>
#include <Wire.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include "config.h" // เก็บ Wi-Fi / URL / API Key แยกไว้ใน config.h (ติด .gitignore ไม่ขึ้น Git)

// ============================================================================
// 1. ตั้งค่าก่อนอัปโหลดลงบอร์ดจริง (แก้ไขค่าความลับในไฟล์ config.h)
// ============================================================================

const char* WIFI_SSID     = SECRET_WIFI_SSID;
const char* WIFI_PASSWORD = SECRET_WIFI_PASSWORD;

// 1.2 โหมดเวลา:
//   true  = โหมดพรีเซนต์อาจารย์ (เข้าห้อง 10 วิ -> ใช้งาน 30 วิ -> เตือนไฟเหลือง 15 วิสุดท้าย)
//   false = เวลาใช้งานจริง (เข้าห้อง 10 นาที -> ใช้งาน 3 ชม. -> เตือนไฟเหลือง 20 นาทีสุดท้าย)
const bool DEMO_FAST_MODE = true;

const char* API_ENDPOINT  = SECRET_API_ENDPOINT;
const char* IOT_API_KEY   = SECRET_IOT_API_KEY;

// 1.4 ห้องที่บอร์ดนี้ควบคุม (R301 = ห้อง 1 ... R306 = ห้อง 6)
const char* ROOM_ID         = "R301";
const int   ROOM_NUMBER_INT = 301;

// 1.5 ตั้งค่าอุปกรณ์ต่อพ่วง
const bool ENABLE_BUZZER    = true;
//   false = Passive Buzzer (ใช้เสียง tone — พบบ่อยสุด)
//   true  = Active Buzzer (จ่ายไฟ HIGH/LOW ตรง ๆ — ถ้าเสียงเบาหรือเพี้ยนให้ลองสลับเป็น true)
const bool BUZZER_IS_ACTIVE = false;
const bool ENABLE_OLED      = true;   // จอ OLED I2C (SSD1306 128x64) ไม่ต้องลง Library เพิ่ม!

// ============================================================================
// 2. ขา GPIO ของบอร์ด ESP32 จริง (ใช้ได้ทั้งบอร์ด 30 ขา และ 38 ขา)
// ============================================================================
const int PIN_LED_BUILTIN = 2;    // ไฟสีฟ้าบนบอร์ด (กะพริบ = กำลังต่อ Wi-Fi, ติดค้าง = ต่อติดแล้ว)
const int PIN_LED_GREEN   = 26;   // LED สีเขียว (+ ตัวต้านทาน 220Ω -> GND)
const int PIN_LED_YELLOW  = 33;   // LED สีเหลือง (+ ตัวต้านทาน 220Ω -> GND)
const int PIN_LED_RED     = 25;   // LED สีแดง (+ ตัวต้านทาน 220Ω -> GND)
const int PIN_BUZZER      = 14;   // Buzzer ขา (+) -> GPIO 14, ขา (-) -> GND
const int PIN_OLED_SDA    = 21;   // จอ OLED ขา SDA -> GPIO 21 (มาตรฐาน I2C ESP32)
const int PIN_OLED_SCL    = 22;   // จอ OLED ขา SCL -> GPIO 22 (มาตรฐาน I2C ESP32)

// ============================================================================
// 3. TIMING CONSTANTS (ปรับอัตโนมัติตาม DEMO_FAST_MODE)
// ============================================================================
const unsigned long GRACE_SECONDS       = DEMO_FAST_MODE ? 10UL  : (10UL * 60UL);
const unsigned long USAGE_SECONDS       = DEMO_FAST_MODE ? 30UL  : (180UL * 60UL);
const unsigned long WARNING_20M_SECONDS = DEMO_FAST_MODE ? 15UL  : (20UL * 60UL);

const unsigned long POLL_INTERVAL_MS    = DEMO_FAST_MODE ? 2000UL : 4000UL; // ซิงค์ไวขึ้นในโหมดพรีเซนต์
const unsigned long HTTP_TIMEOUT_MS     = 20000;  // 20 วิ รองรับ 2-step TLS redirect เสถียรสุด
const unsigned long REMOTE_ALERT_COOLDOWN_MS = 10000; // ป้องกันสแปม Buzzer 10 วินาที/ครั้ง
const unsigned long DISPLAY_REFRESH_MS  = 500;
const unsigned long WARN_REPEAT_MS      = DEMO_FAST_MODE ? 60000UL : 300000UL;
const unsigned long OVER_REPEAT_MS      = DEMO_FAST_MODE ? 25000UL : 300000UL;
const int           MAX_OVERTIME_BEEPS  = 2; // เตือนหมดเวลาสูงสุด 2 ครั้งแล้วเงียบ (ไม่ให้รำคาญ)

// ============================================================================
// 4. OLED SSD1306 128x64 I2C DRIVER (Built-in ใช้แค่ Wire.h ไม่ต้องลง Library!)
// ============================================================================
uint8_t oledAddr = 0x3C;
bool oledReady = false;
uint8_t oledBuf[1024]; // 128 x 64 / 8

void oledCmd(uint8_t c) {
  Wire.beginTransmission(oledAddr);
  Wire.write(0x00);
  Wire.write(c);
  Wire.endTransmission();
}

void oledInit() {
  if (!ENABLE_OLED) return;
  Wire.begin(PIN_OLED_SDA, PIN_OLED_SCL);
  Wire.setClock(400000);

  // ตรวจหาจอ OLED อัตโนมัติที่แอดเดรส 0x3C หรือ 0x3D
  Wire.beginTransmission(0x3C);
  if (Wire.endTransmission() == 0) {
    oledAddr = 0x3C;
    oledReady = true;
  } else {
    Wire.beginTransmission(0x3D);
    if (Wire.endTransmission() == 0) {
      oledAddr = 0x3D;
      oledReady = true;
    }
  }
  if (!oledReady) {
    Serial.println("[OLED] Not detected on I2C (SDA=21, SCL=22). Continuing without OLED.");
    return;
  }
  Serial.printf("[OLED] SSD1306 detected at 0x%02X (SDA=%d, SCL=%d)\n", oledAddr, PIN_OLED_SDA, PIN_OLED_SCL);

  const uint8_t initSeq[] = {
    0xAE, 0xD5, 0x80, 0xA8, 0x3F, 0xD3, 0x00, 0x40,
    0x8D, 0x14, 0x20, 0x00, 0xA1, 0xC8, 0xDA, 0x12,
    0x81, 0xCF, 0xD9, 0xF1, 0xDB, 0x40, 0xA4, 0xA6, 0xAF
  };
  for (size_t i = 0; i < sizeof(initSeq); i++) oledCmd(initSeq[i]);
  memset(oledBuf, 0, sizeof(oledBuf));
}

void oledClear() {
  memset(oledBuf, 0, sizeof(oledBuf));
}

void oledSetPixel(int x, int y) {
  if (x < 0 || x >= 128 || y < 0 || y >= 64) return;
  oledBuf[x + (y / 8) * 128] |= (1 << (y & 7));
}

void oledFlush() {
  if (!oledReady) return;
  oledCmd(0x21); oledCmd(0); oledCmd(127);
  oledCmd(0x22); oledCmd(0); oledCmd(7);
  for (int i = 0; i < 1024; i += 16) {
    Wire.beginTransmission(oledAddr);
    Wire.write(0x40);
    for (int j = 0; j < 16; j++) Wire.write(oledBuf[i + j]);
    Wire.endTransmission();
  }
}

// 5x7 Minimal Font (0-9, A-Z, : - ! / . space)
void oledGetGlyph(char ch, uint8_t out[5]) {
  static const uint8_t digits[10][5] = {
    {0x3E,0x51,0x49,0x45,0x3E}, {0x00,0x42,0x7F,0x40,0x00}, {0x42,0x61,0x51,0x49,0x46},
    {0x21,0x41,0x45,0x4B,0x31}, {0x18,0x14,0x12,0x7F,0x10}, {0x27,0x45,0x45,0x45,0x39},
    {0x3C,0x4A,0x49,0x49,0x30}, {0x01,0x71,0x09,0x05,0x03}, {0x36,0x49,0x49,0x49,0x36},
    {0x06,0x49,0x49,0x29,0x1E}
  };
  static const uint8_t letters[26][5] = {
    {0x7E,0x11,0x11,0x11,0x7E}, {0x7F,0x49,0x49,0x49,0x36}, {0x3E,0x41,0x41,0x41,0x22},
    {0x7F,0x41,0x41,0x22,0x1C}, {0x7F,0x49,0x49,0x49,0x41}, {0x7F,0x09,0x09,0x09,0x01},
    {0x3E,0x41,0x49,0x49,0x7A}, {0x7F,0x08,0x08,0x08,0x7F}, {0x00,0x41,0x7F,0x41,0x00},
    {0x20,0x40,0x41,0x3F,0x01}, {0x7F,0x08,0x14,0x22,0x41}, {0x7F,0x40,0x40,0x40,0x40},
    {0x7F,0x02,0x0C,0x02,0x7F}, {0x7F,0x04,0x08,0x10,0x7F}, {0x3E,0x41,0x41,0x41,0x3E},
    {0x7F,0x09,0x09,0x09,0x06}, {0x3E,0x41,0x51,0x21,0x5E}, {0x7F,0x09,0x19,0x29,0x46},
    {0x46,0x49,0x49,0x49,0x31}, {0x01,0x01,0x7F,0x01,0x01}, {0x3F,0x40,0x40,0x40,0x3F},
    {0x1F,0x20,0x40,0x20,0x1F}, {0x3F,0x40,0x38,0x40,0x3F}, {0x63,0x14,0x08,0x14,0x63},
    {0x07,0x08,0x70,0x08,0x07}, {0x61,0x51,0x49,0x45,0x43}
  };
  memset(out, 0, 5);
  if (ch >= 'a' && ch <= 'z') ch = ch - 'a' + 'A';
  if (ch >= '0' && ch <= '9') { memcpy(out, digits[ch - '0'], 5); return; }
  if (ch >= 'A' && ch <= 'Z') { memcpy(out, letters[ch - 'A'], 5); return; }
  if (ch == ':') { out[2] = 0x36; return; }
  if (ch == '-') { out[1] = out[2] = out[3] = 0x08; return; }
  if (ch == '!') { out[2] = 0x5F; return; }
  if (ch == '.') { out[2] = 0x60; return; }
  if (ch == '/') { out[0]=0x20; out[1]=0x10; out[2]=0x08; out[3]=0x04; out[4]=0x02; return; }
}

void oledDrawText(int x, int y, const char* txt, int scale) {
  uint8_t g[5];
  while (*txt) {
    oledGetGlyph(*txt++, g);
    for (int col = 0; col < 5; col++) {
      for (int row = 0; row < 7; row++) {
        if (g[col] & (1 << row)) {
          for (int sx = 0; sx < scale; sx++) {
            for (int sy = 0; sy < scale; sy++) {
              oledSetPixel(x + col * scale + sx, y + row * scale + sy);
            }
          }
        }
      }
    }
    x += 6 * scale;
  }
}

void oledDrawCentered(int y, const char* txt, int scale) {
  int w = (int)strlen(txt) * 6 * scale - scale;
  int x = (128 - w) / 2;
  if (x < 0) x = 0;
  oledDrawText(x, y, txt, scale);
}

void oledDrawHLine(int y) {
  for (int x = 0; x < 128; x++) oledSetPixel(x, y);
}

// ============================================================================
// 5. STATE
// ============================================================================
enum TimerPhase {
  PHASE_AVAILABLE,
  PHASE_GRACE,
  PHASE_ACTIVE,
  PHASE_WARNING_20M,
  PHASE_OVERTIME
};

portMUX_TYPE stateMux = portMUX_INITIALIZER_UNLOCKED;
volatile bool sessionActive = false;
String activeSessionId = "";
volatile unsigned long baseElapsedSec = 0;
volatile unsigned long syncedAtMs = 0;
volatile bool pendingStartBeep = false;
volatile bool pendingRemoteAlert = false;
TimerPhase currentPhase = PHASE_AVAILABLE;
TimerPhase prevPhase = PHASE_AVAILABLE;

unsigned long lastPollMs = 0;
unsigned long lastDisplayUpdateMs = 0;
unsigned long lastAlertSoundMs = 0;
unsigned long lastWiFiRetryMs = 0;
bool wifiWasConnected = false;

// ============================================================================
// 6. BUZZER (รองรับทั้ง Passive และ Active Buzzer + ไม่มีทางเสียงค้าง!)
// ============================================================================
void stopBuzzerNow() {
  if (!BUZZER_IS_ACTIVE) {
    noTone(PIN_BUZZER);
  }
  digitalWrite(PIN_BUZZER, LOW);
}

void beepOnce(unsigned int freqHz, unsigned long durationMs) {
  if (!ENABLE_BUZZER) return;
  if (BUZZER_IS_ACTIVE) {
    digitalWrite(PIN_BUZZER, HIGH);
    delay(durationMs);
    digitalWrite(PIN_BUZZER, LOW);
  } else {
    tone(PIN_BUZZER, freqHz);
    delay(durationMs);
    noTone(PIN_BUZZER);
    digitalWrite(PIN_BUZZER, LOW);
  }
}

void playStartBeep() {
  // ทำนองเริ่มใช้งานนุ่ม ๆ (C5 -> E5)
  beepOnce(523, 130);
  delay(60);
  beepOnce(659, 180);
}

void playYellowWarningAlarm() {
  if (!sessionActive) return;
  Serial.println("[BUZZER] YELLOW 20-min Gentle Library Chime!");
  for (int r = 0; r < 2; r++) {
    if (!sessionActive) { stopBuzzerNow(); return; }
    beepOnce(659, 150); delay(55);
    if (!sessionActive) { stopBuzzerNow(); return; }
    beepOnce(784, 150); delay(55);
    if (!sessionActive) { stopBuzzerNow(); return; }
    beepOnce(1047, 240);
    if (r == 0) delay(220);
  }
}

void playOvertimeAlarm() {
  if (!sessionActive) return;
  Serial.println("[BUZZER] RED OVERTIME Polite Chime!");
  for (int r = 0; r < 2; r++) {
    if (!sessionActive) { stopBuzzerNow(); return; }
    beepOnce(784, 180); delay(70);
    if (!sessionActive) { stopBuzzerNow(); return; }
    beepOnce(659, 260);
    if (r == 0) delay(220);
  }
}

// ============================================================================
// 7. REAL ESP32 WI-FI (Auto-Channel + No Modem Sleep + Onboard Blue LED)
// ============================================================================
void connectWiFi() {
  unsigned long now = millis();
  if (WiFi.status() == WL_CONNECTED) {
    digitalWrite(PIN_LED_BUILTIN, HIGH); // ไฟฟ้าบนบอร์ดติดค้าง = Wi-Fi พร้อมใช้งาน
    if (!wifiWasConnected) {
      wifiWasConnected = true;
      Serial.println();
      Serial.printf("[WIFI] Connected! IP: %s | RSSI: %d dBm\n",
                    WiFi.localIP().toString().c_str(), WiFi.RSSI());
    }
    return;
  }

  // ไฟฟ้าบนบอร์ดกะพริบ = กำลังต่อ Wi-Fi
  digitalWrite(PIN_LED_BUILTIN, ((now / 300) % 2) == 0 ? HIGH : LOW);

  if (wifiWasConnected) {
    wifiWasConnected = false;
    Serial.println("[WIFI] Connection lost. Reconnecting...");
  }

  if (lastWiFiRetryMs == 0 || (now - lastWiFiRetryMs) >= 10000) {
    lastWiFiRetryMs = now;
    Serial.printf("[WIFI] Connecting to \"%s\"...\n", WIFI_SSID);
    WiFi.mode(WIFI_STA);
    WiFi.setSleep(false);
    WiFi.setAutoReconnect(true);
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  }
}

// ============================================================================
// 8. POLL WEB COUNTER STATUS FROM REAL GOOGLE APPS SCRIPT
// ============================================================================
String extractJsonString(const String& body, const char* key) {
  String pat = "\"" + String(key) + "\":\"";
  int idx = body.indexOf(pat);
  if (idx == -1) return "";
  int start = idx + pat.length();
  int end = body.indexOf("\"", start);
  return (end > start) ? body.substring(start, end) : "";
}

long extractJsonLong(const String& body, const char* key) {
  String pat = "\"" + String(key) + "\":";
  int idx = body.indexOf(pat);
  if (idx == -1) return 0;
  int start = idx + pat.length();
  while (start < (int)body.length() && body[start] == ' ') start++;
  return body.substring(start).toInt();
}

void pollWebRoomTimer() {
  if (WiFi.status() != WL_CONNECTED) return;
  unsigned long now = millis();
  if (lastPollMs != 0 && (now - lastPollMs) < POLL_INTERVAL_MS) return;
  lastPollMs = now;

  String url = String(API_ENDPOINT) + "?path=/api/room-timer&room_id=" + String(ROOM_ID) + "&api_key=" + String(IOT_API_KEY);
  unsigned long pollStartMs = millis();
  int code = -1;
  String payload = "";

  // ขั้นที่ 1: เรียก script.google.com แบบไม่ Auto-Redirect (แก้บั๊ก HTTP -1 บน ESP32!)
  {
    WiFiClientSecure client1;
    client1.setInsecure();
    client1.setHandshakeTimeout(20);

    HTTPClient http1;
    const char* headerKeys[] = { "Location" };
    http1.collectHeaders(headerKeys, 1);
    http1.setFollowRedirects(HTTPC_DISABLE_FOLLOW_REDIRECTS);
    http1.setTimeout(HTTP_TIMEOUT_MS);
    http1.setReuse(false);

    if (!http1.begin(client1, url)) {
      Serial.println("[HTTP] Step 1 begin failed.");
      return;
    }

    code = http1.GET();
    String redirectUrl = "";
    if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
      redirectUrl = http1.header("Location");
    } else if (code == 200) {
      payload = http1.getString();
    }
    http1.end();
    client1.stop();

    // ขั้นที่ 2: เปิด TLS socket ใหม่ไปยัง script.googleusercontent.com เพื่อรับ JSON จริง
    if (redirectUrl.length() > 0) {
      WiFiClientSecure client2;
      client2.setInsecure();
      client2.setHandshakeTimeout(20);

      HTTPClient http2;
      http2.setFollowRedirects(HTTPC_DISABLE_FOLLOW_REDIRECTS);
      http2.setTimeout(HTTP_TIMEOUT_MS);
      http2.setReuse(false);

      if (http2.begin(client2, redirectUrl)) {
        code = http2.GET();
        if (code == 200) {
          payload = http2.getString();
        }
        http2.end();
      } else {
        Serial.println("[HTTP] Step 2 redirect begin failed.");
        code = -1;
      }
      client2.stop();
    }
  }

  if (code == 200) {
    if (payload.indexOf("\"active\":") == -1) {
      Serial.println("[WARN] Server response missing 'active' field! Please re-deploy Code_Real_5Tables_Sheet.gs (New version) or check IOT_API_KEY.");
      Serial.println("[RAW] " + payload.substring(0, 180));
      return;
    }
    bool isActive = (payload.indexOf("\"active\":true") != -1);
    String sessId = extractJsonString(payload, "session_id");
    long elapsed  = extractJsonLong(payload, "elapsed_sec");
    String alertNonce = extractJsonString(payload, "alert_nonce");

    static String lastHandledAlertNonce = "";
    static unsigned long lastRemoteBuzzMs = 0;
    if (alertNonce.length() > 0 && alertNonce != lastHandledAlertNonce) {
      lastHandledAlertNonce = alertNonce;
      unsigned long nowBuzz = millis();
      if (lastRemoteBuzzMs == 0 || (nowBuzz - lastRemoteBuzzMs) >= REMOTE_ALERT_COOLDOWN_MS) {
        lastRemoteBuzzMs = nowBuzz;
        Serial.println("[REMOTE ALERT] Web counter pressed 'แจ้งเตือน' -> Buzzing room now!");
        pendingRemoteAlert = true;
      } else {
        Serial.println("[REMOTE ALERT] Ignored (anti-spam 10s cooldown).");
      }
    }

    if (isActive) {
      bool isNewSession = (!sessionActive || sessId != activeSessionId);
      if (isNewSession) {
        Serial.printf("[SYNC] Web Counter STARTED %s (session=%s, elapsed=%lds)\n",
                      ROOM_ID, sessId.c_str(), elapsed);
        pendingStartBeep = true;
      }
      unsigned long rttCompSec = (millis() - pollStartMs) / 2000UL;
      unsigned long nextBase = (elapsed >= 0) ? ((unsigned long)elapsed + rttCompSec) : 0;
      unsigned long nextSyncMs = millis();

      portENTER_CRITICAL(&stateMux);
      sessionActive = true;
      baseElapsedSec = nextBase;
      syncedAtMs = nextSyncMs;
      portEXIT_CRITICAL(&stateMux);
      activeSessionId = sessId;
    } else {
      if (sessionActive) {
        Serial.printf("[SYNC] Web Counter RETURNED KEY -> %s is now AVAILABLE!\n", ROOM_ID);
        pendingStartBeep = true;
      }
      unsigned long nextSyncMs = millis();
      portENTER_CRITICAL(&stateMux);
      sessionActive = false;
      baseElapsedSec = 0;
      syncedAtMs = nextSyncMs;
      portEXIT_CRITICAL(&stateMux);
      activeSessionId = "";
    }
  } else {
    Serial.printf("[HTTP] Poll error code: %d\n", code);
  }
}

// ============================================================================
// 9. PHASE MACHINE, LEDs & DISPLAY
// ============================================================================
unsigned long getLiveElapsedSec() {
  portENTER_CRITICAL(&stateMux);
  bool act = sessionActive;
  unsigned long base = baseElapsedSec;
  unsigned long syncMs = syncedAtMs;
  portEXIT_CRITICAL(&stateMux);
  if (!act) return 0;
  return base + ((millis() - syncMs) / 1000UL);
}

void updatePhaseAndAlarms() {
  static int overtimeBeepCount = 0;
  unsigned long now = millis();
  if (!sessionActive) {
    currentPhase = PHASE_AVAILABLE;
    prevPhase = PHASE_AVAILABLE;
    overtimeBeepCount = 0;
    pendingRemoteAlert = false;
    stopBuzzerNow();
    return;
  }

  unsigned long elapsed = getLiveElapsedSec();
  if (elapsed < GRACE_SECONDS) {
    currentPhase = PHASE_GRACE;
  } else {
    unsigned long usageElapsed = elapsed - GRACE_SECONDS;
    if (usageElapsed >= USAGE_SECONDS) {
      currentPhase = PHASE_OVERTIME;
    } else {
      unsigned long rem = USAGE_SECONDS - usageElapsed;
      currentPhase = (rem <= WARNING_20M_SECONDS) ? PHASE_WARNING_20M : PHASE_ACTIVE;
    }
  }

  if (currentPhase == PHASE_GRACE || currentPhase == PHASE_ACTIVE) {
    overtimeBeepCount = 0;
  }

  if (currentPhase != prevPhase) {
    if (currentPhase == PHASE_ACTIVE && prevPhase == PHASE_GRACE) {
      Serial.println("[TIMER] Grace period finished -> Starting countdown!");
      playStartBeep();
    } else if (currentPhase == PHASE_WARNING_20M) {
      playYellowWarningAlarm();
      lastAlertSoundMs = now;
    } else if (currentPhase == PHASE_OVERTIME) {
      playOvertimeAlarm();
      overtimeBeepCount = 1;
      lastAlertSoundMs = now;
    }
    prevPhase = currentPhase;
  }

  // เตือนซ้ำเฉพาะตอนหมดเวลา สูงสุดไม่เกิน MAX_OVERTIME_BEEPS (2 ครั้ง) แล้วเงียบไม่ให้รำคาญ!
  if (currentPhase == PHASE_OVERTIME &&
      overtimeBeepCount < MAX_OVERTIME_BEEPS &&
      (now - lastAlertSoundMs) >= OVER_REPEAT_MS) {
    playOvertimeAlarm();
    overtimeBeepCount++;
    lastAlertSoundMs = now;
  }
}

void updateLEDs() {
  bool slowBlink = ((millis() / 600) % 2) == 0;
  bool fastBlink = ((millis() / 300) % 2) == 0;

  switch (currentPhase) {
    case PHASE_AVAILABLE:
      digitalWrite(PIN_LED_GREEN,  LOW);
      digitalWrite(PIN_LED_YELLOW, LOW);
      digitalWrite(PIN_LED_RED,    LOW);
      break;
    case PHASE_GRACE:
      digitalWrite(PIN_LED_GREEN,  slowBlink ? HIGH : LOW);
      digitalWrite(PIN_LED_YELLOW, LOW);
      digitalWrite(PIN_LED_RED,    LOW);
      break;
    case PHASE_ACTIVE:
      digitalWrite(PIN_LED_GREEN,  HIGH);
      digitalWrite(PIN_LED_YELLOW, LOW);
      digitalWrite(PIN_LED_RED,    LOW);
      break;
    case PHASE_WARNING_20M:
      digitalWrite(PIN_LED_GREEN,  LOW);
      digitalWrite(PIN_LED_YELLOW, fastBlink ? HIGH : LOW);
      digitalWrite(PIN_LED_RED,    LOW);
      break;
    case PHASE_OVERTIME:
      digitalWrite(PIN_LED_GREEN,  LOW);
      digitalWrite(PIN_LED_YELLOW, fastBlink ? HIGH : LOW);
      digitalWrite(PIN_LED_RED,    HIGH);
      break;
  }
}

void updateOLEDDisplay() {
  if (!oledReady) return;
  unsigned long now = millis();
  if (now - lastDisplayUpdateMs < DISPLAY_REFRESH_MS) return;
  lastDisplayUpdateMs = now;
  bool colonOn = ((now / 500) % 2) == 0;

  oledClear();

  // แถบบน: ชื่อห้อง + สถานะ Wi-Fi
  char topBuf[24];
  snprintf(topBuf, sizeof(topBuf), "SSKRU %s", ROOM_ID);
  oledDrawText(2, 1, topBuf, 1);
  oledDrawText(100, 1, (WiFi.status() == WL_CONNECTED) ? "WIFI" : "WAIT", 1);
  oledDrawHLine(11);

  char bigText[16] = "FREE";
  const char* statusText = "ROOM AVAILABLE";

  if (currentPhase == PHASE_AVAILABLE) {
    snprintf(bigText, sizeof(bigText), "FREE");
    statusText = "ROOM AVAILABLE";
  } else {
    unsigned long elapsed = getLiveElapsedSec();
    if (currentPhase == PHASE_GRACE) {
      unsigned long rem = (elapsed < GRACE_SECONDS) ? (GRACE_SECONDS - elapsed) : 0;
      snprintf(bigText, sizeof(bigText), "%02lu%c%02lu", rem / 60, colonOn ? ':' : ' ', rem % 60);
      statusText = "ENTER ROOM NOW";
    } else if (currentPhase == PHASE_OVERTIME) {
      snprintf(bigText, sizeof(bigText), "00%c00", colonOn ? ':' : ' ');
      statusText = "TIME UP! RETURN";
    } else {
      unsigned long usageElapsed = elapsed - GRACE_SECONDS;
      unsigned long remSec = (usageElapsed < USAGE_SECONDS) ? (USAGE_SECONDS - usageElapsed) : 0;
      if (remSec >= 3600) {
        snprintf(bigText, sizeof(bigText), "%02lu%c%02lu",
                 remSec / 3600, colonOn ? ':' : ' ', (remSec % 3600) / 60);
      } else {
        snprintf(bigText, sizeof(bigText), "%02lu%c%02lu",
                 remSec / 60, colonOn ? ':' : ' ', remSec % 60);
      }
      statusText = (currentPhase == PHASE_WARNING_20M) ? "WARN! PACK UP" : "IN USE - ACTIVE";
    }
  }

  // ตัวเลขใหญ่มากตรงกลาง (3x scale)
  oledDrawCentered(19, bigText, 3);
  oledDrawHLine(48);
  // สถานะด้านล่าง
  oledDrawCentered(53, statusText, 1);

  oledFlush();
}

// ============================================================================
// 10. SETUP & LOOP
// ============================================================================
// Background FreeRTOS Task บน Core 0: งานเบา (ไฟ LED + จอ OLED + Buzzer) ยอมคาย CPU ทุก 25ms -> ไม่มีทางติด Watchdog!
void uiDisplayTask(void* pvParameters) {
  (void)pvParameters;
  for (;;) {
    if (pendingStartBeep) {
      pendingStartBeep = false;
      playStartBeep();
    }
    if (pendingRemoteAlert) {
      pendingRemoteAlert = false;
      playYellowWarningAlarm();
    }
    updatePhaseAndAlarms();
    updateLEDs();
    updateOLEDDisplay();
    vTaskDelay(pdMS_TO_TICKS(25));
  }
}

void setup() {
  Serial.begin(115200);
  delay(250);
  Serial.println("\n=============================================");
  Serial.printf("  SSKRU Smart Library REAL ESP32 (%s OLED)\n", ROOM_ID);
  Serial.printf("  Mode: %s | Grace=%lus | Usage=%lus | Warn=%lus\n",
                DEMO_FAST_MODE ? "DEMO FAST (Presentation)" : "REAL TIME",
                GRACE_SECONDS, USAGE_SECONDS, WARNING_20M_SECONDS);
  Serial.println("=============================================");

  pinMode(PIN_LED_BUILTIN, OUTPUT);
  pinMode(PIN_LED_GREEN,   OUTPUT);
  pinMode(PIN_LED_YELLOW,  OUTPUT);
  pinMode(PIN_LED_RED,     OUTPUT);
  pinMode(PIN_BUZZER,      OUTPUT);
  stopBuzzerNow();

  oledInit();
  if (oledReady) {
    oledClear();
    oledDrawCentered(12, "SSKRU LIBRARY", 1);
    oledDrawCentered(28, ROOM_ID, 2);
    oledDrawCentered(50, "STARTING...", 1);
    oledFlush();
  }

  // ทดสอบไฟทีละสี (เขียว -> เหลือง -> แดง) + เสียงสั้น 1 ที เพื่อเช็กว่าต่อสายถูกครบตอนเสียบไฟ!
  digitalWrite(PIN_LED_GREEN, HIGH);  delay(220); digitalWrite(PIN_LED_GREEN, LOW);
  digitalWrite(PIN_LED_YELLOW, HIGH); delay(220); digitalWrite(PIN_LED_YELLOW, LOW);
  digitalWrite(PIN_LED_RED, HIGH);    delay(220); digitalWrite(PIN_LED_RED, LOW);
  playStartBeep();

  // แยกงานจอ + ไฟ + เสียงไปไว้บน Core 0 (งานเบา ไม่ติด Watchdog) และให้ Core 1 (loop) ดึง HTTPS!
  xTaskCreatePinnedToCore(uiDisplayTask, "UiDisplayTask", 4096, NULL, 1, NULL, 0);
  Serial.println("[READY] Dual-Core Ready! Waiting for librarian to click 'ให้กุญแจ' on web app...");
}

void loop() {
  connectWiFi();
  pollWebRoomTimer();
  delay(100);
}
