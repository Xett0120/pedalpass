#include <Arduino.h>
#include <WiFi.h>
#include <WebServer.h>
#include <Preferences.h>
#include <ESP32Servo.h>
#include <BLEDevice.h>
#include <BLESecurity.h>
#include <atomic>
#include "servo_bench_page.h"
#include "esp_wifi.h"
#include "soc/soc.h"
#include "soc/rtc_cntl_reg.h"

/**
 * ============================================================================
 * SMART BIKE LOCK IoT SYSTEM — MILESTONE 2: ESP32 FIRMWARE (PlatformIO main.cpp)
 * Complete Servo, 3-LED (Green/Yellow/Red), Buzzer & Mobile App Controller
 * ============================================================================
 *
 * HARDWARE PINOUT (Matched to Your Verified 2-Layer FR4 PCB Layout):
 * ----------------------------------------------------------------------------
 * - ESP32 VIN (5V Pin 1)   <-- Left Green MP1584EN #1 OUT+ (Calibrated to 5.00V)
 * - MG996R & SG90 VCC      <-- Right Green MP1584EN #2 OUT+ (Calibrated to 5.00V)
 * - Common Star Ground     <-- 3S BMS P-, Both MP1584EN GND, ESP32 GND (Pins 6,13,19)
 *
 * - GPIO 17               --> SG90 Micro Servo (Deadbolt Locking Pin)
 * - GPIO 18               --> MG996R Metal-Gear Servo (Curved C-Shackle Bolt)
 * - GPIO 19 (Pin 12)       --> Active Piezo Buzzer (+) [Audio Feedback & Alarm]
 * - GPIO 21 (Pin 14)       --> 220-Ohm Resistor #1 --> Red LED (+) [Locked / Available]
 * - GPIO 22 (Pin 17)       --> 220-Ohm Resistor #2 --> Yellow LED (+) [On Park / Temp Lock]
 * - GPIO 23 (Pin 18)       --> 220-Ohm Resistor #3 --> Green LED (+) [Unlocked / Riding]
 * - GPIO 26 (Top Pin 10)   <-- Optional SW-420 Vibration Sensor DO (INPUT_PULLDOWN)
 * - GPIO 27 (Top Pin 9)    <-- Optional KW11-3Z Limit Switch NO (INPUT_PULLUP)
 * ============================================================================
 */

// ============================================================================
// 1. WIFI SOFTAP CONFIGURATION (1-DEVICE SLOT LIMIT: max_connection = 1)
// ============================================================================
const char* BIKE_ID      = "bike01";
const char* BLE_SERVICE = "0627d3c3-8b67-4f53-8d5a-23eb6472bc01";
const char* BLE_STATUS  = "0627d3c3-8b67-4f53-8d5a-23eb6472bc02";
const char* BLE_COMMAND = "0627d3c3-8b67-4f53-8d5a-23eb6472bc03";
const char* BLE_REPLY   = "0627d3c3-8b67-4f53-8d5a-23eb6472bc04";
const char* AP_SSID      = "Bike01_Lock";
const char* AP_PASS      = "smartbike01";  // WPA2 password (min 8 chars)
const int   AP_CHANNEL   = 1;
const int   AP_HIDDEN    = 0;
const int   AP_MAX_CONN  = 1;              // 1 student connection slot at a time

// ============================================================================
// 2. GPIO PIN DEFINITIONS (MATCHED TO YOUR VERIFIED 2-LAYER PCB)
// ============================================================================
const int PIN_BUILTIN_LED  = 2;   // Onboard Blue LED on ESP32 (lights up when Wi-Fi AP is ready!)
const int PIN_SERVO_CLATCH = 18;  // MG996R Curved C-Shackle Servo
const int PIN_SERVO_LOCK   = 17;  // SG90 Deadbolt Pin Servo
const int PIN_BUZZER       = 19;  // Active Piezo Buzzer (+) (Pin 8 from left on rotated header)
const int PIN_LED_RED      = 21;  // Red LED (+) via 220-ohm [Locked / Available] (Pin 6)
const int PIN_LED_YELLOW   = 22;  // Yellow LED (+) via 220-ohm [On Park / Temp Locked] (Pin 3)
const int PIN_LED_GREEN    = 23;  // Green LED (+) via 220-ohm [Unlocked / Riding] (Pin 2)
const int PIN_VIBRATION    = 26;  // Optional SW-420 Vibration Sensor DO
const int PIN_LIMIT_SW     = 27;  // Optional KW11-3Z Limit Switch NO

// ============================================================================
// 3. SERVO ANGLES & TIMING CONSTANTS
// ============================================================================
int CLATCH_ANGLE_CLOSED = 0;    // MG996R 0°   = Shackle closed
constexpr int SHACKLE_MAX_ANGLE = 540;
constexpr int SHACKLE_MIN_PULSE_US = 500;
constexpr int SHACKLE_MAX_PULSE_US = 2400;
int CLATCH_ANGLE_OPEN = SHACKLE_MAX_ANGLE;

int PIN_ANGLE_RETRACTED = 0;    // SG90 0°  = Deadbolt pin retracted (unlocked)
int PIN_ANGLE_ENGAGED   = 90;   // SG90 90° = Deadbolt pin engaged (locked into notch)

struct ServoCalibration {
  int open = SHACKLE_MAX_ANGLE;
  int closed = 0;
  int raised = 0;
  int engaged = 90;
  int raiseMs = 400;
  int shackleMs = 850;
  int engageMs = 400;
  int pinWhenOpen = 1;
};

ServoCalibration activeCalibration;
ServoCalibration stagedCalibration;
bool servoMaintenance = false;
bool calibrationStaged = false;
bool openBenchTested = false;
enum class BenchStep { None, Raised, Open, Closed, PinnedOpen, PinnedClosed };
BenchStep benchStep = BenchStep::None;
char servoAdminPassword[17];
#ifdef PEDALPASS_WIFI_ONLY_SERVO_BENCH
constexpr bool WIFI_ONLY_SERVO_BENCH = true;
#else
constexpr bool WIFI_ONLY_SERVO_BENCH = false;
#endif

const unsigned long STATIONARY_REQUIRED_MS = 3000;
const unsigned long IDLE_CLIENT_KICK_MS    = 180000;
const unsigned long PRE_ALARM_WINDOW_MS    = 10000;
const unsigned long FULL_SIREN_DURATION_MS = 10000;

bool enforceLimitSwitchCheck = false;
bool deauthOnReturn          = false;

// ============================================================================
// 4. THE 4-STATE LOCK LIFECYCLE
// ============================================================================
enum LockState {
  STATE_AVAILABLE          = 0,  // Red LED ON    | Physically Locked | Free to borrow
  STATE_IN_USE_RIDING      = 1,  // Green LED ON  | Physically Open   | Bound to Ride Token
  STATE_IN_USE_TEMP_LOCKED = 2,  // Yellow LED ON | Physically Locked | Bound to Ride Token (On Park!)
  STATE_RETURNED           = 3   // Red LED ON    | Physically Locked | Session ended
};

// ============================================================================
// 5. GLOBAL OBJECTS & RUNTIME STATE
// ============================================================================
WebServer   server(80);
Preferences prefs;
Servo       cLatchServo;
Servo       pinServo;

LockState   currentState           = STATE_AVAILABLE;
String      activeRideToken        = "";
String      activeStudentId        = "";
int         tempLockCount          = 0;
int         lastCLatchAngle        = 0;
int         lastPinAngle           = 90;

unsigned long lastVibrationMs      = 0;
unsigned long lastClientActivityMs = 0;
uint8_t       connectedClientCount = 0;

bool          preAlarmTriggered    = false;
unsigned long preAlarmTimestampMs  = 0;
bool          fullSirenActive      = false;
unsigned long fullSirenStartMs     = 0;
unsigned long lastVibrationBurstMs = 0;
int           vibrationPulseCount  = 0;
unsigned long manualLedOverrideMs  = 0;  // Pauses automatic state LED during manual bench tests

// ============================================================================
// 6. ACOUSTIC & 3-LED STATUS FEEDBACK (RED / YELLOW PARK / GREEN RIDE)
// ============================================================================
void beepTone(int onMs, int offMs, int repeats = 1) {
  for (int i = 0; i < repeats; i++) {
    digitalWrite(PIN_BUZZER, HIGH);
    delay(onMs);
    digitalWrite(PIN_BUZZER, LOW);
    if (i + 1 < repeats || offMs > 0) {
      delay(offMs);
    }
  }
}

void soundUnlockSuccess() {
  beepTone(70, 50, 1);
  beepTone(140, 0, 1);
}

void soundTempLockPark() {
  beepTone(220, 0, 1);
}

void soundReturnComplete() {
  beepTone(160, 80, 2);
}

void soundSpokeHazardAbort() {
  for (int i = 0; i < 4; i++) {
    digitalWrite(PIN_LED_RED, HIGH);
    digitalWrite(PIN_BUZZER, HIGH);
    delay(80);
    digitalWrite(PIN_LED_RED, LOW);
    digitalWrite(PIN_BUZZER, LOW);
    delay(60);
  }
}

void soundPreAlarmWarning() {
  for (int i = 0; i < 3; i++) {
    digitalWrite(PIN_LED_RED, HIGH);
    digitalWrite(PIN_BUZZER, HIGH);
    delay(110);
    digitalWrite(PIN_LED_RED, LOW);
    digitalWrite(PIN_BUZZER, LOW);
    delay(90);
  }
}

void updateStatusLEDs() {
  if (fullSirenActive) {
    return;
  }
  // If user clicked a manual LED test button in the last 20 seconds, do not overwrite it!
  if (manualLedOverrideMs > 0 && (millis() - manualLedOverrideMs < 20000)) {
    return;
  }
  manualLedOverrideMs = 0;

  if (currentState == STATE_IN_USE_RIDING) {
    digitalWrite(PIN_LED_GREEN, HIGH);
    digitalWrite(PIN_LED_YELLOW, LOW);
    digitalWrite(PIN_LED_RED, LOW);
  } else if (currentState == STATE_IN_USE_TEMP_LOCKED) {
    digitalWrite(PIN_LED_GREEN, LOW);
    digitalWrite(PIN_LED_YELLOW, HIGH);
    digitalWrite(PIN_LED_RED, LOW);
  } else {
    digitalWrite(PIN_LED_GREEN, LOW);
    digitalWrite(PIN_LED_YELLOW, LOW);
    digitalWrite(PIN_LED_RED, HIGH);
  }
}

void runBootSelfTest() {
  digitalWrite(PIN_LED_RED, LOW);
  digitalWrite(PIN_LED_YELLOW, LOW);
  digitalWrite(PIN_LED_GREEN, LOW);

  // Blink onboard Blue LED (GPIO 2) + external Red -> Yellow -> Green LEDs
  digitalWrite(PIN_BUILTIN_LED, HIGH);
  digitalWrite(PIN_LED_RED, HIGH);
  delay(200);
  digitalWrite(PIN_BUILTIN_LED, LOW);
  digitalWrite(PIN_LED_RED, LOW);

  digitalWrite(PIN_BUILTIN_LED, HIGH);
  digitalWrite(PIN_LED_YELLOW, HIGH);
  delay(200);
  digitalWrite(PIN_BUILTIN_LED, LOW);
  digitalWrite(PIN_LED_YELLOW, LOW);

  digitalWrite(PIN_BUILTIN_LED, HIGH);
  digitalWrite(PIN_LED_GREEN, HIGH);
  delay(200);
  digitalWrite(PIN_LED_GREEN, LOW);

  beepTone(60, 50, 2);
  updateStatusLEDs();
}

// ============================================================================
// 7. SEQUENTIAL DUAL-SERVO INTERLOCK (MOVES 1 SERVO AT A TIME, THEN DETACHES)
// ============================================================================
void movePinServo(int targetAngle, int waitMs = 420) {
  pinServo.attach(PIN_SERVO_LOCK, 500, 2400);
  pinServo.write(targetAngle);
  delay(waitMs);
  pinServo.detach();
  lastPinAngle = targetAngle;
}

void writeShackleAngle(int targetAngle) {
  const int boundedAngle = constrain(targetAngle, 0, SHACKLE_MAX_ANGLE);
  cLatchServo.writeMicroseconds(map(boundedAngle, 0, SHACKLE_MAX_ANGLE, SHACKLE_MIN_PULSE_US, SHACKLE_MAX_PULSE_US));
}

void moveCLatchServo(int targetAngle, int waitMs = 850) {
  cLatchServo.attach(PIN_SERVO_CLATCH, SHACKLE_MIN_PULSE_US, SHACKLE_MAX_PULSE_US);
  writeShackleAngle(targetAngle);
  delay(waitMs);
  cLatchServo.detach();
  lastCLatchAngle = targetAngle;
}

void executePhysicalUnlock() {
  movePinServo(PIN_ANGLE_RETRACTED, activeCalibration.raiseMs);
  moveCLatchServo(CLATCH_ANGLE_OPEN, activeCalibration.shackleMs);
  if (activeCalibration.pinWhenOpen) movePinServo(PIN_ANGLE_ENGAGED, activeCalibration.engageMs);
}

bool executePhysicalLock(String &errorReason) {
  if (lastVibrationMs > 0 && (millis() - lastVibrationMs < STATIONARY_REQUIRED_MS)) {
    errorReason = "SPOKE_HAZARD_WHEEL_MOVING: Stop bike completely for 3 seconds before locking.";
    soundSpokeHazardAbort();
    return false;
  }

  movePinServo(PIN_ANGLE_RETRACTED, activeCalibration.raiseMs);

  cLatchServo.attach(PIN_SERVO_CLATCH, SHACKLE_MIN_PULSE_US, SHACKLE_MAX_PULSE_US);
  writeShackleAngle(CLATCH_ANGLE_CLOSED);
  delay(activeCalibration.shackleMs);
  lastCLatchAngle = CLATCH_ANGLE_CLOSED;

  bool limitClosedCleanly = (digitalRead(PIN_LIMIT_SW) == LOW);
  if (enforceLimitSwitchCheck && !limitClosedCleanly) {
    writeShackleAngle(CLATCH_ANGLE_OPEN);
    delay(activeCalibration.shackleMs);
    cLatchServo.detach();
    lastCLatchAngle = CLATCH_ANGLE_OPEN;
    if (activeCalibration.pinWhenOpen) movePinServo(PIN_ANGLE_ENGAGED, activeCalibration.engageMs);
    soundSpokeHazardAbort();
    errorReason = "SPOKE_OBSTRUCTION_AUTO_REVERSED: Shackle touched a spoke and auto-retracted to Open!";
    return false;
  }

  cLatchServo.detach();
  movePinServo(PIN_ANGLE_ENGAGED, activeCalibration.engageMs);

  preAlarmTriggered = false;
  fullSirenActive   = false;
  return true;
}

// ============================================================================
// 8. NON-VOLATILE FLASH PERSISTENCE
// ============================================================================
void saveStateToFlash() {
  prefs.begin("bikelock", false);
  prefs.putInt("state", (int)currentState);
  prefs.putString("token", activeRideToken);
  prefs.putString("student", activeStudentId);
  prefs.putInt("tcount", tempLockCount);
  prefs.end();
}

void loadStateFromFlash() {
  prefs.begin("bikelock", true);
  currentState    = (LockState)prefs.getInt("state", (int)STATE_AVAILABLE);
  activeRideToken = prefs.getString("token", "");
  activeStudentId = prefs.getString("student", "");
  tempLockCount   = prefs.getInt("tcount", 0);
  prefs.end();
  lastCLatchAngle = (currentState == STATE_IN_USE_RIDING) ? CLATCH_ANGLE_OPEN : CLATCH_ANGLE_CLOSED;
  lastPinAngle    = (currentState == STATE_IN_USE_RIDING && !activeCalibration.pinWhenOpen)
    ? PIN_ANGLE_RETRACTED : PIN_ANGLE_ENGAGED;
}

String stateToString(LockState s) {
  switch (s) {
    case STATE_AVAILABLE:          return "AVAILABLE";
    case STATE_IN_USE_RIDING:      return "IN_USE_RIDING";
    case STATE_IN_USE_TEMP_LOCKED: return "IN_USE_TEMP_LOCKED";
    case STATE_RETURNED:           return "RETURNED";
    default:                       return "UNKNOWN";
  }
}

struct BleCommand {
  int connection;
  char text[224];
};

QueueHandle_t bleCommands = nullptr;
BLEServer* bleServer = nullptr;
BLECharacteristic* bleStatus = nullptr;
BLECharacteristic* bleReply = nullptr;
constexpr int NoBleConnection = -1;
std::atomic<int> activeBleConnection{NoBleConnection};
std::atomic<bool> bleNeedsAdvertising{false};
uint32_t blePasskey = 0;
bool wifiOn = false;
bool bleAdvertising = false;
bool bleDisconnectRequested = false;
unsigned long bleSessionStarted = 0;
bool servingBle = false;
String bleToken, bleRider;

class LockBleCallbacks : public BLEServerCallbacks, public BLECharacteristicCallbacks {
  BleCommand packet{};
  size_t used = 0;
  bool complete = false;

  void onConnect(BLEServer* server, esp_ble_gatts_cb_param_t* event) override {
    const int connection = event->connect.conn_id;
    int expected = NoBleConnection;
    if (!activeBleConnection.compare_exchange_strong(expected, connection)) {
      server->disconnect(connection);
      return;
    }
    used = 0;
    complete = false;
    xQueueReset(bleCommands);
    bleReply->setValue(String(""));
  }

  void onDisconnect(BLEServer*, esp_ble_gatts_cb_param_t* event) override {
    int connection = event->disconnect.conn_id;
    if (activeBleConnection.compare_exchange_strong(connection, NoBleConnection)) {
      bleNeedsAdvertising = true;
    }
  }

  void onWrite(BLECharacteristic* characteristic, esp_ble_gatts_cb_param_t* event) override {
    const int connection = event->write.conn_id;
    if (connection != activeBleConnection.load()) return;
    const auto length = characteristic->getLength();
    if (complete || length == 0 || length > 20 || used + length >= sizeof(packet.text)) return;
    memcpy(packet.text + used, characteristic->getData(), length);
    used += length;
    if (packet.text[used - 1] != '\n') return;
    packet.text[used - 1] = '\0';
    complete = true;
    packet.connection = connection;
    xQueueSend(bleCommands, &packet, 0);
  }
};

void startBle() {
  static LockBleCallbacks callbacks;
  if (!BLEDevice::init(BIKE_ID)) return;
  BLESecurity::setAuthenticationMode(true, true, true);
  BLESecurity::setCapability(ESP_IO_CAP_OUT);
  BLESecurity::setPassKey(true, blePasskey);
  BLESecurity::setEncryptionLevel(ESP_BLE_SEC_ENCRYPT_MITM);
  BLESecurity::setForceAuthentication(false);
  bleServer = BLEDevice::createServer();
  bleServer->setCallbacks(&callbacks);
  bleServer->advertiseOnDisconnect(false);
  BLEService* service = bleServer->createService(BLE_SERVICE);
  bleStatus = service->createCharacteristic(BLE_STATUS, BLECharacteristic::PROPERTY_READ);
  bleStatus->setValue(String(BIKE_ID) + "|" + stateToString(currentState));
  auto* command = service->createCharacteristic(BLE_COMMAND, BLECharacteristic::PROPERTY_WRITE);
  command->setAccessPermissions(ESP_GATT_PERM_WRITE_ENC_MITM);
  command->setCallbacks(&callbacks);
  bleReply = service->createCharacteristic(BLE_REPLY, BLECharacteristic::PROPERTY_READ);
  bleReply->setAccessPermissions(ESP_GATT_PERM_READ_ENC_MITM);
  service->start();

  BLEAdvertisementData advertisement;
  advertisement.setFlags(ESP_BLE_ADV_FLAG_GEN_DISC | ESP_BLE_ADV_FLAG_BREDR_NOT_SPT);
  advertisement.setCompleteServices(BLEUUID(BLE_SERVICE));
  BLEAdvertisementData scanResponse;
  scanResponse.setName(BIKE_ID);
  auto* advertising = BLEDevice::getAdvertising();
  advertising->setAdvertisementData(advertisement);
  advertising->setScanResponseData(scanResponse);
  advertising->setScanResponse(true);
}

void pauseBleAdvertising() {
  if (!bleAdvertising) return;
  BLEDevice::getAdvertising()->stop();
  bleAdvertising = false;
}

// ============================================================================
// 9. CORS & JSON API ENDPOINTS (APP WORKFLOW + HARDWARE DIAGNOSTICS)
// ============================================================================
void sendCorsHeaders() {
  if (servingBle) return;
  server.sendHeader("Access-Control-Allow-Origin", "*");
  server.sendHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  server.sendHeader("Access-Control-Allow-Headers", "Content-Type, X-Ride-Token");
}

String lockArg(const char* name) {
  if (!servingBle) return server.arg(name);
  return strcmp(name, "token") == 0 ? bleToken : bleRider;
}

void sendLockReply(int code, const String& json) {
  if (servingBle) {
    bleReply->setValue(json);
  } else {
    server.send(code, "application/json", json);
  }
}

void handleOptions() {
  sendCorsHeaders();
  server.send(204);
}

void recordClientActivity() {
  lastClientActivityMs = millis();
}

void handleApiStatus() {
  recordClientActivity();
  sendCorsHeaders();
  bool wheelStationary = (lastVibrationMs == 0) || (millis() - lastVibrationMs >= STATIONARY_REQUIRED_MS);
  bool limitClosed     = (digitalRead(PIN_LIMIT_SW) == LOW);

  String json = "{";
  json += "\"bike_id\":\"" + String(BIKE_ID) + "\",";
  json += "\"state\":\"" + stateToString(currentState) + "\",";
  json += "\"active_student\":\"" + activeStudentId + "\",";
  json += "\"has_active_token\":" + String(activeRideToken.length() > 0 ? "true" : "false") + ",";
  json += "\"physically_locked\":" + String((currentState != STATE_IN_USE_RIDING) ? "true" : "false") + ",";
  json += "\"clatch_angle\":" + String(lastCLatchAngle) + ",";
  json += "\"pin_angle\":" + String(lastPinAngle) + ",";
  json += "\"wheel_stationary\":" + String(wheelStationary ? "true" : "false") + ",";
  json += "\"limit_switch_closed\":" + String(limitClosed ? "true" : "false") + ",";
  json += "\"enforce_limit_sw\":" + String(enforceLimitSwitchCheck ? "true" : "false") + ",";
  json += "\"temp_lock_count\":" + String(tempLockCount) + ",";
  json += "\"alarm_active\":" + String(fullSirenActive ? "true" : "false");
  json += "}";
  server.send(200, "application/json", json);
}

void handleApiUnlock() {
  if (servoMaintenance) {
    sendLockReply(409, "{\"ok\":false,\"error\":\"Lock is in servo maintenance.\"}");
    return;
  }
  recordClientActivity();
  sendCorsHeaders();
  String token     = lockArg("token");
  String studentId = lockArg("student_id");
  if (studentId.length() == 0) studentId = "2023-STUDENT";

  if (token.length() < 3) {
    sendLockReply(400, "{\"ok\":false,\"error\":\"Please enter or generate a Ride Token first.\"}");
    return;
  }

  if (currentState == STATE_AVAILABLE || currentState == STATE_RETURNED) {
    if (servingBle && bleRider.isEmpty()) {
      sendLockReply(403, "{\"ok\":false,\"error\":\"Start a ride in the app before unlocking.\"}");
      return;
    }
    prefs.begin("bikelock", false);
    if (prefs.isKey("last_return")) prefs.remove("last_return");
    prefs.end();
    manualLedOverrideMs = 0;
    activeRideToken = token;
    activeStudentId = studentId;
    tempLockCount   = 0;
    currentState    = STATE_IN_USE_RIDING;
    saveStateToFlash();

    updateStatusLEDs();
    executePhysicalUnlock();
    soundUnlockSuccess();

    sendLockReply(200,
      "{\"ok\":true,\"bike_id\":\"" + String(BIKE_ID) + "\",\"state\":\"IN_USE_RIDING\",\"message\":\"Unlock sequence completed.\"}");
    return;
  }

  if (currentState == STATE_IN_USE_TEMP_LOCKED || currentState == STATE_IN_USE_RIDING) {
    if (token != activeRideToken) {
      soundSpokeHazardAbort();
      updateStatusLEDs();
      sendLockReply(403,
        "{\"ok\":false,\"error\":\"ACCESS DENIED: Bike is currently parked/reserved by another student's Ride Token!\"}");
      return;
    }
    currentState = STATE_IN_USE_RIDING;
    saveStateToFlash();

    updateStatusLEDs();
    executePhysicalUnlock();
    soundUnlockSuccess();

    sendLockReply(200,
      "{\"ok\":true,\"bike_id\":\"" + String(BIKE_ID) + "\",\"state\":\"IN_USE_RIDING\",\"message\":\"Resume unlock sequence completed.\"}");
    return;
  }
}

void handleApiTempLock() {
  recordClientActivity();
  sendCorsHeaders();
  String token = lockArg("token");

  if (currentState != STATE_IN_USE_RIDING) {
    sendLockReply(400, "{\"ok\":false,\"error\":\"Bike must be in IN_USE_RIDING state to engage Temporary Park Lock.\"}");
    return;
  }
  if (token != activeRideToken) {
    soundSpokeHazardAbort();
    updateStatusLEDs();
    sendLockReply(403, "{\"ok\":false,\"error\":\"INVALID_RIDE_TOKEN: Token does not match active borrower.\"}");
    return;
  }

  String err = "";
  if (!executePhysicalLock(err)) {
    sendLockReply(409, "{\"ok\":false,\"error\":\"" + err + "\"}");
    return;
  }

  currentState = STATE_IN_USE_TEMP_LOCKED;
  manualLedOverrideMs = 0;
  tempLockCount++;
  saveStateToFlash();
  updateStatusLEDs();
  soundTempLockPark();

  sendLockReply(200,
    "{\"ok\":true,\"bike_id\":\"" + String(BIKE_ID) + "\",\"state\":\"IN_USE_TEMP_LOCKED\",\"temp_lock_count\":" + String(tempLockCount) + ",\"message\":\"Park lock sequence completed. Bike remains reserved.\"}");
}

void handleApiReturn() {
  recordClientActivity();
  sendCorsHeaders();
  String token = lockArg("token");

  if (currentState == STATE_AVAILABLE && token.length() > 0) {
    prefs.begin("bikelock", true);
    bool alreadyReturned = prefs.getString("last_return", "") == token;
    prefs.end();
    if (alreadyReturned) {
      sendLockReply(200,
        "{\"ok\":true,\"bike_id\":\"" + String(BIKE_ID) + "\",\"state\":\"AVAILABLE\",\"lock_confirmed\":true}");
      return;
    }
  }

  if (currentState != STATE_IN_USE_RIDING && currentState != STATE_IN_USE_TEMP_LOCKED) {
    sendLockReply(400, "{\"ok\":false,\"error\":\"Bike is already AVAILABLE (no active ride to return).\"}");
    return;
  }
  if (token != activeRideToken) {
    soundSpokeHazardAbort();
    updateStatusLEDs();
    sendLockReply(403, "{\"ok\":false,\"error\":\"INVALID_RIDE_TOKEN: Only the active borrower can return this bike.\"}");
    return;
  }

  if (currentState == STATE_IN_USE_RIDING) {
    String err = "";
    if (!executePhysicalLock(err)) {
      sendLockReply(409, "{\"ok\":false,\"error\":\"" + err + "\"}");
      return;
    }
  }

  int finalTempLocks   = tempLockCount;
  String finishedToken = activeRideToken;
  String finishedStud  = activeStudentId;

  prefs.begin("bikelock", false);
  prefs.putString("last_return", finishedToken);
  prefs.end();

  currentState    = STATE_AVAILABLE;
  manualLedOverrideMs = 0;
  activeRideToken = "";
  activeStudentId = "";
  tempLockCount   = 0;
  saveStateToFlash();
  updateStatusLEDs();
  soundReturnComplete();

  String receiptJson = "{";
  receiptJson += "\"ok\":true,";
  receiptJson += "\"bike_id\":\"" + String(BIKE_ID) + "\",";
  receiptJson += "\"state\":\"AVAILABLE\",";
  if (!servingBle) receiptJson += "\"student_id\":\"" + finishedStud + "\",";
  receiptJson += "\"lock_confirmed\":true,";
  receiptJson += "\"temp_lock_count\":" + String(finalTempLocks) + ",";
  if (!servingBle) receiptJson += "\"ride_token\":\"" + finishedToken + "\",";
  receiptJson += "\"message\":\"RED LED ON: Ride ended & bike locked. Slot released back to AVAILABLE!\"";
  receiptJson += "}";
  sendLockReply(200, receiptJson);

  if (!servingBle && deauthOnReturn) {
    delay(600);
    esp_wifi_deauth_sta(0);
  }
}

void handleApiTest() {
  if (servoMaintenance || server.arg("target") == "mg996r" || server.arg("target") == "sg90") {
    server.send(403, "application/json", "{\"ok\":false,\"error\":\"Use the Servo Calibration page for servo tests.\"}");
    return;
  }
  recordClientActivity();
  sendCorsHeaders();
  String target = server.arg("target");
  String msg    = "";

  if (target == "led_red") {
    manualLedOverrideMs = millis();
    digitalWrite(PIN_LED_RED, HIGH);
    digitalWrite(PIN_LED_YELLOW, LOW);
    digitalWrite(PIN_LED_GREEN, LOW);
    msg = "RED LED (GPIO 21) turned ON (Yellow & Green OFF).";
  } else if (target == "led_yellow") {
    manualLedOverrideMs = millis();
    digitalWrite(PIN_LED_RED, LOW);
    digitalWrite(PIN_LED_YELLOW, HIGH);
    digitalWrite(PIN_LED_GREEN, LOW);
    msg = "YELLOW PARK LED (GPIO 22) turned ON (Red & Green OFF).";
  } else if (target == "led_green") {
    manualLedOverrideMs = millis();
    digitalWrite(PIN_LED_RED, LOW);
    digitalWrite(PIN_LED_YELLOW, LOW);
    digitalWrite(PIN_LED_GREEN, HIGH);
    msg = "GREEN RIDE LED (GPIO 23) turned ON (Red & Yellow OFF).";
  } else if (target == "led_all") {
    manualLedOverrideMs = millis();
    digitalWrite(PIN_LED_RED, HIGH);
    digitalWrite(PIN_LED_YELLOW, HIGH);
    digitalWrite(PIN_LED_GREEN, HIGH);
    msg = "All 3 LEDs (GPIO 21, 22, 23) turned ON simultaneously.";
  } else if (target == "led_off") {
    manualLedOverrideMs = millis();
    digitalWrite(PIN_LED_RED, LOW);
    digitalWrite(PIN_LED_YELLOW, LOW);
    digitalWrite(PIN_LED_GREEN, LOW);
    msg = "All 3 LEDs turned OFF.";
  } else if (target == "buzzer_beep") {
    soundUnlockSuccess();
    msg = "Piezo Buzzer (GPIO 19) played unlock beep.";
  } else if (target == "buzzer_prealarm") {
    soundPreAlarmWarning();
    updateStatusLEDs();
    msg = "Piezo Buzzer (GPIO 19) played I LOCK IT PRO Triple Pre-Alarm.";
  } else if (target == "selftest") {
    runBootSelfTest();
    msg = "Executed full LED + Buzzer boot self-test.";
  } else if (target == "toggle_limit") {
    enforceLimitSwitchCheck = !enforceLimitSwitchCheck;
    msg = String("Limit Switch (GPIO 27) enforcement is now ") + (enforceLimitSwitchCheck ? "ENABLED" : "DISABLED");
  } else {
    server.send(400, "application/json", "{\"ok\":false,\"error\":\"UNKNOWN_TEST_TARGET\"}");
    return;
  }

  server.send(200, "application/json", "{\"ok\":true,\"message\":\"" + msg + "\"}");
}

void handleApiReset() {
  if (servoMaintenance) {
    server.send(409, "application/json", "{\"ok\":false,\"error\":\"Finish servo maintenance first.\"}");
    return;
  }
  recordClientActivity();
  sendCorsHeaders();
  currentState      = STATE_AVAILABLE;
  activeRideToken   = "";
  activeStudentId   = "";
  tempLockCount     = 0;
  fullSirenActive   = false;
  preAlarmTriggered = false;
  saveStateToFlash();

  movePinServo(PIN_ANGLE_RETRACTED, activeCalibration.raiseMs);
  moveCLatchServo(CLATCH_ANGLE_CLOSED, activeCalibration.shackleMs);
  movePinServo(PIN_ANGLE_ENGAGED, activeCalibration.engageMs);
  updateStatusLEDs();
  beepTone(120, 60, 2);

  server.send(200, "application/json",
    "{\"ok\":true,\"state\":\"AVAILABLE\",\"message\":\"Reset to AVAILABLE after running the calibrated close sequence.\"}");
}

// ============================================================================
// 10. BUILT-IN MOBILE APP & HARDWARE DIAGNOSTIC PORTAL (http://192.168.4.1)
// ============================================================================
void setActiveCalibration(const ServoCalibration &settings) {
  activeCalibration = settings;
  CLATCH_ANGLE_OPEN = settings.open;
  CLATCH_ANGLE_CLOSED = settings.closed;
  PIN_ANGLE_RETRACTED = settings.raised;
  PIN_ANGLE_ENGAGED = settings.engaged;
}

bool validCalibration(const ServoCalibration &s) {
  return s.open >= 0 && s.open <= SHACKLE_MAX_ANGLE && s.closed >= 0 && s.closed <= SHACKLE_MAX_ANGLE && s.open != s.closed &&
    s.raised >= 0 && s.raised <= 180 && s.engaged >= 0 && s.engaged <= 180 && s.raised != s.engaged &&
    s.raiseMs >= 300 && s.raiseMs <= 3000 && s.shackleMs >= 500 && s.shackleMs <= 3000 &&
    s.engageMs >= 300 && s.engageMs <= 3000 && (s.pinWhenOpen == 0 || s.pinWhenOpen == 1);
}

void loadServoCalibration() {
  ServoCalibration settings;
  prefs.begin("servo", true);
  if (prefs.getBytesLength("active540") == sizeof(settings) &&
      prefs.getBytes("active540", &settings, sizeof(settings)) == sizeof(settings) && validCalibration(settings)) {
    setActiveCalibration(settings);
  } else if (prefs.getBytesLength("active") == sizeof(settings) &&
      prefs.getBytes("active", &settings, sizeof(settings)) == sizeof(settings) &&
      validCalibration(settings) && settings.open <= 180 && settings.closed <= 180) {
    // Preserve the PWM endpoints of a previously bench-tested calibration.
    settings.open *= 3;
    settings.closed *= 3;
    setActiveCalibration(settings);
  }
  servoMaintenance = prefs.getBool("maintenance", false);
  prefs.end();
}

bool servoAdminAuthorized() {
  if (WIFI_ONLY_SERVO_BENCH) return true;
  if (server.authenticate("admin", servoAdminPassword)) return true;
  server.requestAuthentication();
  return false;
}

int calibrationArg(const char *key) {
  String value = server.arg(key);
  if (value.isEmpty() || value.length() > 4) return -1;
  for (char digit : value) if (digit < '0' || digit > '9') return -1;
  return value.toInt();
}

ServoCalibration requestedCalibration() {
  ServoCalibration settings;
  settings.open = calibrationArg("open");
  settings.closed = calibrationArg("closed");
  settings.raised = calibrationArg("raised");
  settings.engaged = calibrationArg("engaged");
  settings.raiseMs = calibrationArg("raiseMs");
  settings.shackleMs = calibrationArg("shackleMs");
  settings.engageMs = calibrationArg("engageMs");
  settings.pinWhenOpen = calibrationArg("pinWhenOpen");
  return settings;
}

bool sameCalibration(const ServoCalibration &a, const ServoCalibration &b) {
  return a.open == b.open && a.closed == b.closed && a.raised == b.raised && a.engaged == b.engaged &&
    a.raiseMs == b.raiseMs && a.shackleMs == b.shackleMs && a.engageMs == b.engageMs && a.pinWhenOpen == b.pinWhenOpen;
}

void handleServoSettings() {
  if (!servoAdminAuthorized()) return;
  const bool showingStaged = calibrationStaged && !server.hasArg("active");
  const ServoCalibration &s = showingStaged ? stagedCalibration : activeCalibration;
  String body = "{\"bike\":\"" + String(BIKE_ID) + "\",\"open\":" + s.open + ",\"closed\":" + s.closed;
  body += ",\"raised\":" + String(s.raised) + ",\"engaged\":" + s.engaged + ",\"raiseMs\":" + s.raiseMs;
  body += ",\"shackleMs\":" + String(s.shackleMs) + ",\"engageMs\":" + s.engageMs + ",\"pinWhenOpen\":" + s.pinWhenOpen;
  body += ",\"step\":" + String(static_cast<int>(benchStep)) + ",\"staged\":" + String(showingStaged ? "true" : "false");
  body += ",\"openTested\":" + String(openBenchTested ? "true" : "false");
  body += ",\"maintenance\":" + String(servoMaintenance ? "true" : "false") + "}";
  server.sendHeader("Cache-Control", "no-store");
  server.send(200, "application/json", body);
}

void handleServoBenchCommand() {
  if (!servoAdminAuthorized()) return;
  if (server.header("X-Servo-Bench") != "1" || server.arg("bike") != BIKE_ID ||
      (currentState != STATE_AVAILABLE && currentState != STATE_RETURNED)) {
    server.send(409, "text/plain", "Bench commands require the selected lock to have no active ride.");
    return;
  }

  String action = server.arg("action");
  const ServoCalibration settings = requestedCalibration();
  if (action == "stage") {
    if (!validCalibration(settings)) {
      server.send(400, "text/plain", "Check the angle and timing ranges. Each servo needs distinct endpoints.");
      return;
    }
    if (!prefs.begin("servo", false) || !prefs.putBool("maintenance", true)) {
      prefs.end();
      server.send(500, "text/plain", "Could not record maintenance mode.");
      return;
    }
    prefs.end();
    servoMaintenance = true;
    calibrationStaged = true;
    stagedCalibration = settings;
    benchStep = BenchStep::None;
    openBenchTested = false;
  } else if (!calibrationStaged || !sameCalibration(settings, stagedCalibration)) {
    server.send(409, "text/plain", "Upload the displayed settings for a bench test first.");
    return;
  } else if (action == "raise") {
    movePinServo(stagedCalibration.raised, stagedCalibration.raiseMs);
    benchStep = BenchStep::Raised;
  } else if ((action == "open" || action == "close") && benchStep == BenchStep::Raised) {
    const bool opening = action == "open";
    moveCLatchServo(opening ? stagedCalibration.open : stagedCalibration.closed, stagedCalibration.shackleMs);
    benchStep = opening ? BenchStep::Open : BenchStep::Closed;
    if (opening && !stagedCalibration.pinWhenOpen) openBenchTested = true;
  } else if (action == "engage" && (benchStep == BenchStep::Closed ||
      (benchStep == BenchStep::Open && stagedCalibration.pinWhenOpen))) {
    movePinServo(stagedCalibration.engaged, stagedCalibration.engageMs);
    benchStep = benchStep == BenchStep::Closed ? BenchStep::PinnedClosed : BenchStep::PinnedOpen;
    if (benchStep == BenchStep::PinnedOpen) openBenchTested = true;
  } else if (action == "apply" && benchStep == BenchStep::PinnedClosed && openBenchTested) {
    if (!prefs.begin("servo", false) ||
        prefs.putBytes("active540", &stagedCalibration, sizeof(stagedCalibration)) != sizeof(stagedCalibration) ||
        !prefs.putBool("maintenance", false)) {
      prefs.end();
      server.send(500, "text/plain", "Apply did not complete. Keep the lock in maintenance and retry.");
      return;
    }
    prefs.end();
    setActiveCalibration(stagedCalibration);
    servoMaintenance = false;
    calibrationStaged = false;
    benchStep = BenchStep::None;
  } else {
    server.send(409, "text/plain", "Run the preceding bench step and verify the position first.");
    return;
  }
  handleServoSettings();
}

void handleRootUi() {
  recordClientActivity();
  String html = R"rawliteral(
<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Smart Bike Lock — bike01 Tester & App</title>
<style>
  :root { --bg: #0f172a; --card: #1e293b; --border: #334155; }
  body { font-family: system-ui, -apple-system, sans-serif; background: var(--bg); color: #f8fafc; margin: 0; padding: 14px; }
  .wrap { max-width: 480px; margin: 0 auto; }
  .card { background: var(--card); border: 1px solid var(--border); border-radius: 16px; padding: 18px; margin-bottom: 14px; box-shadow: 0 8px 20px rgba(0,0,0,0.35); }
  h2, h3 { margin: 0 0 10px 0; }
  .status-row { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; }
  .badge { display: inline-block; padding: 6px 14px; border-radius: 999px; font-weight: 800; font-size: 0.85rem; letter-spacing: 0.4px; }
  .AVAILABLE { background: #dc2626; color: #fff; }
  .IN_USE_RIDING { background: #16a34a; color: #fff; }
  .IN_USE_TEMP_LOCKED { background: #eab308; color: #0f172a; }
  .led-bar { display: flex; gap: 12px; justify-content: center; margin: 12px 0; padding: 10px; background: #0f172a; border-radius: 12px; }
  .led-dot { display: flex; align-items: center; gap: 6px; font-size: 0.82rem; font-weight: 700; opacity: 0.3; transition: 0.2s; }
  .led-dot.active { opacity: 1; transform: scale(1.06); }
  .circle { width: 16px; height: 16px; border-radius: 50%; display: inline-block; }
  .c-red { background: #ef4444; box-shadow: 0 0 10px #ef4444; }
  .c-yel { background: #eab308; box-shadow: 0 0 10px #eab308; }
  .c-grn { background: #22c55e; box-shadow: 0 0 10px #22c55e; }
  input { width: 100%; box-sizing: border-box; padding: 11px 12px; border-radius: 10px; border: 1px solid #475569; background: #0f172a; color: #fff; margin-bottom: 10px; font-size: 0.95rem; }
  button { width: 100%; padding: 12px; border-radius: 10px; border: none; font-weight: 700; font-size: 0.95rem; margin-bottom: 8px; cursor: pointer; transition: 0.15s; }
  button:active { transform: scale(0.98); }
  .btn-unlock { background: #16a34a; color: #fff; }
  .btn-park { background: #eab308; color: #0f172a; }
  .btn-return { background: #dc2626; color: #fff; }
  .btn-sub { background: #334155; color: #e2e8f0; font-size: 0.85rem; padding: 10px; }
  .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  .grid-3 { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8px; }
  #msg { background: #0f172a; border-left: 4px solid #38bdf8; padding: 10px 12px; border-radius: 8px; font-size: 0.88rem; color: #bae6fd; min-height: 20px; margin-top: 8px; }
  .meta { font-size: 0.82rem; color: #94a3b8; margin-bottom: 10px; }
</style>
</head>
<body>
<div class="wrap">
  <div class="card">
    <div class="status-row">
      <h2>🚲 Smart Bike Lock (bike01)</h2>
      <div id="stateBadge" class="badge AVAILABLE">AVAILABLE</div>
    </div>
    <div class="led-bar">
      <div id="ledRed" class="led-dot active"><span class="circle c-red"></span>RED (Locked)</div>
      <div id="ledYel" class="led-dot"><span class="circle c-yel"></span>YELLOW (On Park)</div>
      <div id="ledGrn" class="led-dot"><span class="circle c-grn"></span>GREEN (Riding)</div>
    </div>
    <div id="sensorInfo" class="meta">MG996R: 0° | SG90 Pin: 90° | Park Count: 0</div>

    <div style="display:flex;gap:8px;">
      <input id="tokenInput" placeholder="Ride Token (e.g. RIDE-2026-A1)" style="margin-bottom:8px;" />
      <button class="btn-sub" style="width:130px;margin-bottom:8px;" onclick="genToken()">🎲 New Token</button>
    </div>

    <button class="btn-unlock" onclick="sendCmd('/api/unlock')">🟢 1. Borrow / Unlock (or Resume Ride)</button>
    <button class="btn-park" onclick="sendCmd('/api/templock')">🟡 2. Park Outside Classroom (Temp Lock)</button>
    <button class="btn-return" onclick="sendCmd('/api/return')">🔴 3. End Ride & Return Bike</button>
    <div id="msg">Ready. Tap "New Token" then "Borrow / Unlock" to test the 4-state flow!</div>
  </div>

  <div class="card">
    <h3>🛠️ Hardware Bench Test (Direct Servo / LED / Buzzer)</h3>
    <p class="meta">Test each component on your FR4 PCB individually:</p>

    <p><a href="/servo" style="color:#60a5fa;">Open Servo Calibration</a></p>

    <div class="meta" style="color:#cbd5e1;font-weight:700;margin-top:6px;">3 Status LEDs (GPIO 21, 22, 23) & Buzzer (GPIO 19):</div>
    <div class="grid-3">
      <button class="btn-sub" style="border:1px solid #ef4444;" onclick="hwTest('led_red',1)">🔴 Red (G21)</button>
      <button class="btn-sub" style="border:1px solid #eab308;" onclick="hwTest('led_yellow',1)">🟡 Park (G22)</button>
      <button class="btn-sub" style="border:1px solid #22c55e;" onclick="hwTest('led_green',1)">🟢 Green (G23)</button>
    </div>
    <div class="grid-2">
      <button class="btn-sub" onclick="hwTest('buzzer_beep',1)">🔊 Buzzer Beep (G19)</button>
      <button class="btn-sub" onclick="hwTest('buzzer_prealarm',1)">🚨 Triple Pre-Alarm</button>
    </div>
    <div class="grid-2" style="margin-top:4px;">
      <button class="btn-sub" onclick="hwTest('selftest',1)">✨ Run Full Self-Test</button>
      <button class="btn-sub" style="background:#7f1d1d;color:#fecaca;" onclick="resetLock()">🔄 Force Reset Lock</button>
    </div>
  </div>
</div>

<script>
  const urlParams = new URLSearchParams(window.location.search);
  if (urlParams.get('token')) {
    document.getElementById('tokenInput').value = urlParams.get('token');
    localStorage.setItem('bike01_token', urlParams.get('token'));
  } else if (localStorage.getItem('bike01_token')) {
    document.getElementById('tokenInput').value = localStorage.getItem('bike01_token');
  } else {
    genToken();
  }

  function genToken() {
    const t = 'RIDE-' + Math.random().toString(36).substring(2, 7).toUpperCase();
    document.getElementById('tokenInput').value = t;
    localStorage.setItem('bike01_token', t);
  }

  async function refreshStatus() {
    try {
      const res = await fetch('/api/status');
      const d = await res.json();
      const b = document.getElementById('stateBadge');
      b.textContent = d.state === 'IN_USE_TEMP_LOCKED' ? 'ON PARK (TEMP LOCKED)' : d.state;
      b.className = 'badge ' + d.state;

      document.getElementById('ledRed').className = 'led-dot' + (d.state === 'AVAILABLE' || d.state === 'RETURNED' ? ' active' : '');
      document.getElementById('ledYel').className = 'led-dot' + (d.state === 'IN_USE_TEMP_LOCKED' ? ' active' : '');
      document.getElementById('ledGrn').className = 'led-dot' + (d.state === 'IN_USE_RIDING' ? ' active' : '');

      document.getElementById('sensorInfo').textContent =
        'MG996R (G18): ' + d.clatch_angle + '° | SG90 Pin (G17): ' + d.pin_angle +
        '° | Park Count: ' + d.temp_lock_count;
    } catch (e) {}
  }

  async function sendCmd(path) {
    let token = document.getElementById('tokenInput').value.trim();
    if (!token) { genToken(); token = document.getElementById('tokenInput').value.trim(); }
    localStorage.setItem('bike01_token', token);
    document.getElementById('msg').textContent = 'Running servo sequence...';
    try {
      const res = await fetch(path + '?token=' + encodeURIComponent(token), { method: 'POST' });
      const d = await res.json();
      document.getElementById('msg').textContent = d.message || d.error;
      refreshStatus();
    } catch (e) {
      document.getElementById('msg').textContent = 'Request failed or Wi-Fi disconnected.';
    }
  }

  async function hwTest(target, val) {
    document.getElementById('msg').textContent = 'Testing ' + target + '...';
    try {
      const res = await fetch('/api/test?target=' + target + '&val=' + val, { method: 'POST' });
      const d = await res.json();
      document.getElementById('msg').textContent = d.message || d.error;
      refreshStatus();
    } catch (e) {
      document.getElementById('msg').textContent = 'Error communicating with ESP32.';
    }
  }

  async function resetLock() {
    document.getElementById('msg').textContent = 'Resetting bike01 to AVAILABLE...';
    try {
      const res = await fetch('/api/reset', { method: 'POST' });
      const d = await res.json();
      genToken();
      document.getElementById('msg').textContent = d.message;
      refreshStatus();
    } catch (e) {}
  }

  refreshStatus();
  setInterval(refreshStatus, 2000);
</script>
</body>
</html>
)rawliteral";
  server.send(200, "text/html", html);
}

// ============================================================================
// 11. "I LOCK IT PRO" 2-STAGE ANTI-THEFT ALARM & VIBRATION MONITOR
// ============================================================================
void monitorVibrationAndAlarm() {
  bool vibDetected = (digitalRead(PIN_VIBRATION) == HIGH);

  if (vibDetected) {
    lastVibrationMs = millis();

    if (currentState != STATE_IN_USE_RIDING && !fullSirenActive) {
      if (millis() - lastVibrationBurstMs > 250) {
        lastVibrationBurstMs = millis();
        vibrationPulseCount++;
      }

      if (!preAlarmTriggered && vibrationPulseCount >= 3) {
        preAlarmTriggered   = true;
        preAlarmTimestampMs = millis();
        vibrationPulseCount = 0;
        soundPreAlarmWarning();
        updateStatusLEDs();
      } else if (preAlarmTriggered && (millis() - preAlarmTimestampMs <= PRE_ALARM_WINDOW_MS) && vibrationPulseCount >= 3) {
        fullSirenActive     = true;
        fullSirenStartMs    = millis();
        vibrationPulseCount = 0;
      }
    }
  }

  if (preAlarmTriggered && (millis() - preAlarmTimestampMs > PRE_ALARM_WINDOW_MS)) {
    preAlarmTriggered   = false;
    vibrationPulseCount = 0;
  }

  if (fullSirenActive) {
    unsigned long elapsed = millis() - fullSirenStartMs;
    if (elapsed >= FULL_SIREN_DURATION_MS) {
      fullSirenActive   = false;
      preAlarmTriggered = false;
      digitalWrite(PIN_BUZZER, LOW);
      updateStatusLEDs();
    } else {
      bool fastPhase = ((elapsed / 120) % 2 == 0);
      digitalWrite(PIN_BUZZER, fastPhase ? HIGH : LOW);
      digitalWrite(PIN_LED_RED, fastPhase ? HIGH : LOW);
    }
  }
}

// ============================================================================
// 12. POCKET AUTO-RECONNECT SLOT HIJACK PROTECTION (max_connection = 1)
// ============================================================================
void checkIdleClientTimeout() {
  wifi_sta_list_t staList{};
  if (esp_wifi_ap_get_sta_list(&staList) != ESP_OK) return;

  if (staList.num > 0 && connectedClientCount == 0) {
    connectedClientCount = staList.num;
    lastClientActivityMs = millis();
  } else if (staList.num == 0) {
    connectedClientCount = 0;
  }

  if (connectedClientCount > 0 && (millis() - lastClientActivityMs > IDLE_CLIENT_KICK_MS)) {
    esp_wifi_deauth_sta(0);
    connectedClientCount = 0;
  }
}

// ============================================================================
// 13. ARDUINO SETUP & MAIN LOOP
// ============================================================================
void startWifi() {
  // Start Wi-Fi SoftAP cleanly with low-spike TX power and keep onboard Blue LED (GPIO 2) ON
  WiFi.mode(WIFI_AP);
  WiFi.setTxPower(WIFI_POWER_11dBm);
  delay(100);
  IPAddress local_IP(192, 168, 4, 1);
  IPAddress gateway(192, 168, 4, 1);
  IPAddress subnet(255, 255, 255, 0);
  WiFi.softAPConfig(local_IP, gateway, subnet);
  bool apStarted = WiFi.softAP(AP_SSID, AP_PASS, AP_CHANNEL, AP_HIDDEN, AP_MAX_CONN);
  digitalWrite(PIN_BUILTIN_LED, apStarted ? HIGH : LOW);

  wifiOn = apStarted;
  if (wifiOn) server.begin();
}

bool stopWifi() {
  server.stop();
  if (!WiFi.mode(WIFI_OFF)) {
    server.begin();
    return false;
  }
  wifiOn = false;
  connectedClientCount = 0;
  digitalWrite(PIN_BUILTIN_LED, LOW);
  return true;
}

void handleBleCommand(const BleCommand& packet) {
  String request(packet.text);
  int first = request.indexOf('\t');
  int second = request.indexOf('\t', first + 1);
  if (first < 0 || second < 0) {
    bleReply->setValue(String("{\"ok\":false,\"error\":\"Invalid Bluetooth request.\"}"));
    return;
  }

  String action = request.substring(0, first);
  bleRider = request.substring(first + 1, second);
  bleToken = request.substring(second + 1);
  servingBle = true;
  if (action == "unlock") handleApiUnlock();
  else if (action == "templock") handleApiTempLock();
  else if (action == "return") handleApiReturn();
  else sendLockReply(400, "{\"ok\":false,\"error\":\"Unknown lock command.\"}");
  servingBle = false;
  bleToken = "";
  bleRider = "";
}

void serviceLockConnection() {
  const int connection = activeBleConnection.load();
  const bool bleConnected = connection != NoBleConnection;
  if (!bleConnected) bleDisconnectRequested = false;
  if (wifiOn && WiFi.softAPgetStationNum() > 0) {
    pauseBleAdvertising();
    if (bleConnected) {
      if (!bleDisconnectRequested) {
        bleDisconnectRequested = true;
        bleServer->disconnect(connection);
      }
      return;
    }
    server.handleClient();
    checkIdleClientTimeout();
    return;
  }
  connectedClientCount = 0;

  if (bleConnected) {
    bleAdvertising = false; // A successful connection stops connectable advertisements.
    if (bleDisconnectRequested || (wifiOn && !stopWifi())) return;
    if (!bleSessionStarted) bleSessionStarted = millis();
    BleCommand packet;
    if (xQueueReceive(bleCommands, &packet, 0) == pdTRUE && packet.connection == activeBleConnection.load()) {
      handleBleCommand(packet);
    }
    if (millis() - bleSessionStarted > 45000) {
      bleDisconnectRequested = true;
      bleServer->disconnect(connection);
    }
    return;
  }

  bleSessionStarted = 0;
  if (!wifiOn) startWifi();
  const bool disconnected = bleNeedsAdvertising.exchange(false);
  if (bleServer && (!bleAdvertising || disconnected)) {
    bleStatus->setValue(String(BIKE_ID) + "|" + stateToString(currentState));
    BLEDevice::startAdvertising();
    bleAdvertising = true;
  }
}

void setup() {
  // Disable brownout reset during Wi-Fi RF startup current spike on external 5V buck power
  WRITE_PERI_REG(RTC_CNTL_BROWN_OUT_REG, 0);
  delay(250); // Allow external MP1584EN 5V buck rail to stabilize completely on power-up

  Serial.begin(115200);

  pinMode(PIN_BUILTIN_LED, OUTPUT);
  pinMode(PIN_BUZZER, OUTPUT);
  pinMode(PIN_LED_RED, OUTPUT);
  pinMode(PIN_LED_YELLOW, OUTPUT);
  pinMode(PIN_LED_GREEN, OUTPUT);
  pinMode(PIN_VIBRATION, INPUT_PULLDOWN);
  pinMode(PIN_LIMIT_SW, INPUT_PULLUP);

  digitalWrite(PIN_BUZZER, LOW);

  loadServoCalibration();
  loadStateFromFlash();
  runBootSelfTest();

  server.on("/", HTTP_GET, handleRootUi);
  if (WIFI_ONLY_SERVO_BENCH) {
    Serial.println("Servo bench login: Wi-Fi only (bench firmware)");
  } else {
    snprintf(servoAdminPassword, sizeof(servoAdminPassword), "%08lx%08lx",
      static_cast<unsigned long>(esp_random()), static_cast<unsigned long>(esp_random()));
    if (prefs.begin("servo", false)) {
      String savedPassword = prefs.getString("bench_password", "");
      if (savedPassword.length() == sizeof(servoAdminPassword) - 1) {
        savedPassword.toCharArray(servoAdminPassword, sizeof(servoAdminPassword));
      } else {
        prefs.putString("bench_password", servoAdminPassword);
      }
      prefs.end();
    }
    Serial.printf("Servo bench login (admin): %s\n", servoAdminPassword);
  }
  const char *benchHeaders[] = {"X-Servo-Bench"};
  server.collectHeaders(benchHeaders, 1);
  server.on("/servo", HTTP_GET, []() {
    if (!servoAdminAuthorized()) return;
    server.send_P(200, "text/html", SERVO_BENCH_PAGE);
  });
  server.on("/servo/settings", HTTP_GET, handleServoSettings);
  server.on("/servo/settings", HTTP_POST, handleServoBenchCommand);
  server.on("/api/status", HTTP_GET, handleApiStatus);
  server.on("/api/unlock", HTTP_POST, handleApiUnlock);
  server.on("/api/templock", HTTP_POST, handleApiTempLock);
  server.on("/api/return", HTTP_POST, handleApiReturn);
  server.on("/api/test", HTTP_POST, handleApiTest);
  server.on("/api/reset", HTTP_POST, handleApiReset);

  server.on("/api/status", HTTP_OPTIONS, handleOptions);
  server.on("/api/unlock", HTTP_OPTIONS, handleOptions);
  server.on("/api/templock", HTTP_OPTIONS, handleOptions);
  server.on("/api/return", HTTP_OPTIONS, handleOptions);
  server.on("/api/test", HTTP_OPTIONS, handleOptions);
  server.on("/api/reset", HTTP_OPTIONS, handleOptions);

  WiFi.persistent(false);
  startWifi();
  bleCommands = xQueueCreate(1, sizeof(BleCommand));
  prefs.begin("bikelock", false);
  blePasskey = prefs.getUInt("ble_passkey", 0);
  if (!blePasskey) {
    blePasskey = 100000 + esp_random() % 900000;
    prefs.putUInt("ble_passkey", blePasskey);
  }
  prefs.end();
  Serial.printf("BLE pairing passkey: %06lu\n", static_cast<unsigned long>(blePasskey));
  if (bleCommands) startBle();
}

void loop() {
  serviceLockConnection();
  monitorVibrationAndAlarm();
  updateStatusLEDs();
}
