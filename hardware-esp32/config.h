/**
 * ============================================================================
 * SECRETS.H — ไฟล์ความลับเฉพาะเครื่องนี้ (ถูกบล็อกใน .gitignore ห้าม push ขึ้น Git!)
 * ============================================================================
 * แก้เฉพาะ WIFI_SSID และ WIFI_PASSWORD ของ Hotspot มือถือ แล้วกด Upload ได้เลย
 */

#ifndef SECRETS_H
#define SECRETS_H

// 1) Wi-Fi / Hotspot มือถือ (2.4GHz เท่านั้น)
#define SECRET_WIFI_SSID "ZGMF-X10A"
#define SECRET_WIFI_PASSWORD "113333555555"

// 2) URL ของ Google Apps Script ระบบจริง + API Key
#define SECRET_API_ENDPOINT                                                    \
  "https://script.google.com/macros/s/"                                        \
  "AKfycbz1QFh5c_r2I_JKdtK6xV7nFb5aSbWV-mHF3TcRGQ9vH5g0GXh8vf3PSetQ40mSeHT1/"  \
  "exec"
#define SECRET_IOT_API_KEY "SSKRU_LIB_IOT_KEY_2026"

#endif