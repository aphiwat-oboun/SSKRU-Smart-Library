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
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include "secrets.h" // เก็บ Wi-Fi / URL / API Key แยกไว้ใน secrets.h (ติด .gitignore ไม่ขึ้น Git)

// ============================================================================
// 1. ตั้งค่าก่อนอัปโหลดลงบอร์ดจริง (แก้ไขค่าความลับในไฟล์ secrets.h)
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
const bool ENABLE_TM1637    = true;   // ตั้ง false ได้ถ้าไม่ได้ต่อจอตัวเลข 4 หลัก

// ============================================================================
// 2. ขา GPIO ของบอร์ด ESP32 จริง (ใช้ได้ทั้งบอร์ด 30 ขา และ 38 ขา)
// ============================================================================
const int PIN_LED_BUILTIN = 2;    // ไฟสีฟ้าบนบอร์ด (กะพริบ = กำลังต่อ Wi-Fi, ติดค้าง = ต่อติดแล้ว)
const int PIN_LED_GREEN   = 26;   // LED สีเขียว (+ ตัวต้านทาน 220Ω -> GND)
const int PIN_LED_YELLOW  = 33;   // LED สีเหลือง (+ ตัวต้านทาน 220Ω -> GND)
const int PIN_LED_RED     = 25;   // LED สีแดง (+ ตัวต้านทาน 220Ω -> GND)
const int PIN_BUZZER      = 14;   // Buzzer ขา (+) -> GPIO 14, ขา (-) -> GND
const int PIN_TM1637_CLK  = 18;   // จอ TM1637 ขา CLK
const int PIN_TM1637_DIO  = 19;   // จอ TM1637 ขา DIO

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
// 4. TM1637 4-DIGIT DISPLAY DRIVER (Built-in ไม่ต้องลง Library เพิ่ม)
// ============================================================================
const uint8_t TM1637_DIGITS[10] = {
  0x3F, 0x06, 0x5B, 0x4F, 0x66, 0x6D, 0x7D, 0x07, 0x7F, 0x6F
};

void tm1637Delay() { delayMicroseconds(50); }
void tm1637Start() {
  pinMode(PIN_TM1637_DIO, OUTPUT);
  digitalWrite(PIN_TM1637_DIO, HIGH);
  digitalWrite(PIN_TM1637_CLK, HIGH);
  tm1637Delay();
  digitalWrite(PIN_TM1637_DIO, LOW);
  tm1637Delay();
}
void tm1637Stop() {
  pinMode(PIN_TM1637_CLK, OUTPUT);
  digitalWrite(PIN_TM1637_CLK, LOW);
  tm1637Delay();
  pinMode(PIN_TM1637_DIO, OUTPUT);
  digitalWrite(PIN_TM1637_DIO, LOW);
  tm1637Delay();
  digitalWrite(PIN_TM1637_CLK, HIGH);
  tm1637Delay();
  digitalWrite(PIN_TM1637_DIO, HIGH);
  tm1637Delay();
}
bool tm1637WriteByte(uint8_t b) {
  pinMode(PIN_TM1637_DIO, OUTPUT);
  for (uint8_t i = 0; i < 8; i++) {
    digitalWrite(PIN_TM1637_CLK, LOW);
    tm1637Delay();
    digitalWrite(PIN_TM1637_DIO, (b & 0x01) ? HIGH : LOW);
    tm1637Delay();
    digitalWrite(PIN_TM1637_CLK, HIGH);
    tm1637Delay();
    b >>= 1;
  }
  digitalWrite(PIN_TM1637_CLK, LOW);
  pinMode(PIN_TM1637_DIO, INPUT_PULLUP);
  tm1637Delay();
  digitalWrite(PIN_TM1637_CLK, HIGH);
  tm1637Delay();
  bool ack = (digitalRead(PIN_TM1637_DIO) == LOW);
  digitalWrite(PIN_TM1637_CLK, LOW);
  pinMode(PIN_TM1637_DIO, OUTPUT);
  tm1637Delay();
  return ack;
}
void tm1637Init() {
  if (!ENABLE_TM1637) return;
  pinMode(PIN_TM1637_CLK, OUTPUT);
  pinMode(PIN_TM1637_DIO, OUTPUT);
  digitalWrite(PIN_TM1637_CLK, HIGH);
  digitalWrite(PIN_TM1637_DIO, HIGH);
}
void tm1637WriteSegments(const uint8_t segs[4]) {
  if (!ENABLE_TM1637) return;
  tm1637Start(); tm1637WriteByte(0x40); tm1637Stop();
  tm1637Start(); tm1637WriteByte(0xC0);
  for (int i = 0; i < 4; i++) tm1637WriteByte(segs[i]);
  tm1637Stop();
  tm1637Start(); tm1637WriteByte(0x8F); tm1637Stop();
}
void tm1637ShowNumber(int num, bool showColon) {
  int n = constrain(num, 0, 9999);
  uint8_t segs[4] = {
    TM1637_DIGITS[(n / 1000) % 10],
    TM1637_DIGITS[(n / 100) % 10],
    TM1637_DIGITS[(n / 10) % 10],
    TM1637_DIGITS[n % 10]
  };
  if (showColon) segs[1] |= 0x80;
  tm1637WriteSegments(segs);
}
void tm1637ShowClock(unsigned long a, unsigned long b, bool showColon) {
  uint8_t segs[4] = {
    TM1637_DIGITS[(a / 10) % 10],
    TM1637_DIGITS[a % 10],
    TM1637_DIGITS[(b / 10) % 10],
    TM1637_DIGITS[b % 10]
  };
  if (showColon) segs[1] |= 0x80;
  tm1637WriteSegments(segs);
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

void updateTM1637Display() {
  if (!ENABLE_TM1637) return;
  unsigned long now = millis();
  if (now - lastDisplayUpdateMs < DISPLAY_REFRESH_MS) return;
  lastDisplayUpdateMs = now;
  bool colonOn = ((now / 500) % 2) == 0;

  if (currentPhase == PHASE_AVAILABLE) {
    tm1637ShowNumber(ROOM_NUMBER_INT, false);
    return;
  }

  unsigned long elapsed = getLiveElapsedSec();
  if (currentPhase == PHASE_GRACE) {
    unsigned long rem = (elapsed < GRACE_SECONDS) ? (GRACE_SECONDS - elapsed) : 0;
    tm1637ShowClock(rem / 60, rem % 60, colonOn);
    return;
  }

  if (currentPhase == PHASE_OVERTIME) {
    tm1637ShowClock(0, 0, colonOn);
    return;
  }

  unsigned long usageElapsed = elapsed - GRACE_SECONDS;
  unsigned long remSec = (usageElapsed < USAGE_SECONDS) ? (USAGE_SECONDS - usageElapsed) : 0;
  if (remSec >= 3600) {
    tm1637ShowClock(remSec / 3600, (remSec % 3600) / 60, colonOn);
  } else {
    tm1637ShowClock(remSec / 60, remSec % 60, colonOn);
  }
}

// ============================================================================
// 10. SETUP & LOOP
// ============================================================================
// Background FreeRTOS Task บน Core 0: งานเบา (ไฟ LED + จอ TM1637 + Buzzer) ยอมคาย CPU ทุก 25ms -> ไม่มีทางติด Watchdog!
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
    updateTM1637Display();
    vTaskDelay(pdMS_TO_TICKS(25));
  }
}

void setup() {
  Serial.begin(115200);
  delay(250);
  Serial.println("\n=============================================");
  Serial.printf("  SSKRU Smart Library REAL ESP32 (%s Dual-Core)\n", ROOM_ID);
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

  tm1637Init();
  tm1637ShowNumber(ROOM_NUMBER_INT, false);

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
