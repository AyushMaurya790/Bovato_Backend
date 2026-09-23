# Design Document: WhatsApp Order Confirmation Testing System

## Architecture Overview

The testing system is implemented as a minimally invasive enhancement to the existing `whatsappService.js` module. It introduces a test mode detection mechanism that intercepts phone number routing in the `sendOrderConfirmationWhatsApp` function, redirecting messages to a designated test number while preserving all other functionality.

### Design Principles

1. **Minimal Invasiveness**: Changes are localized to a single function with no impact on existing interfaces
2. **Environment-Driven**: Configuration via environment variables eliminates code changes for mode switching
3. **Observability-First**: Comprehensive logging ensures transparency of test mode operations
4. **Fail-Safe**: Invalid configurations fall back to safe defaults with warnings

---

## Component Design

### 1. Test Mode Detection Module

A helper function that determines whether test mode is active based on environment variables.

**Location**: `whatsappService.js` (internal helper)

**Function Signature**:
```javascript
function isOrderConfirmationTestMode()
```

**Implementation Logic**:
```javascript
function isOrderConfirmationTestMode() {
  const enabled = (process.env.ENABLE_ORDER_CONFIRMATION_TESTING || '').trim().toLowerCase();
  return enabled === 'true';
}
```

**Behavior**:
- Returns `true` if `ENABLE_ORDER_CONFIRMATION_TESTING` equals "true" (case-insensitive, whitespace-trimmed)
- Returns `false` for any other value including undefined, empty string, "false", "1", etc.

**Rationale**: Explicit "true" string matching prevents accidental activation via typos or numeric values.

---

### 2. Test Phone Number Resolution Module

A helper function that retrieves and validates the test phone number from configuration.

**Location**: `whatsappService.js` (internal helper)

**Function Signature**:
```javascript
function getTestPhoneNumber()
```

**Implementation Logic**:
```javascript
function getTestPhoneNumber() {
  const configuredNumber = process.env.TEST_PHONE_NUMBER || '9760157991';
  const { digits, isValid } = normalizeToE164(configuredNumber);
  
  if (!isValid) {
    console.warn(`[WHATSAPP TEST] Invalid TEST_PHONE_NUMBER: ${configuredNumber}. Using default: 9760157991`);
    return normalizeToE164('9760157991').digits;
  }
  
  return digits;
}
```

**Behavior**:
- Reads `TEST_PHONE_NUMBER` environment variable
- Falls back to default `9760157991` if undefined
- Validates using existing `normalizeToE164` function
- Logs warning and uses default if validation fails
- Returns phone number in digits format (e.g., "919760157991")

**Rationale**: Reuses proven phone validation logic and provides safe fallback for misconfiguration.

---

### 3. Modified `sendOrderConfirmationWhatsApp` Function

Enhanced to support test mode with phone number redirection.

**Location**: `whatsappService.js`

**Modifications**:

1. **Test Mode Detection** (after phone validation, before dispatch):
```javascript
// Check if test mode is enabled
const testMode = isOrderConfirmationTestMode();
const originalPhone = digits; // Preserve for logging

if (testMode) {
  digits = getTestPhoneNumber();
  console.log(`🧪 [WHATSAPP TEST MODE] Redirecting order confirmation from +${originalPhone} to +${digits}`);
}
```

2. **Enhanced Logging** (include original phone in test mode):
```javascript
const logPrefix = testMode ? '🧪 [WHATSAPP TEST MODE]' : '✅ [WHATSAPP CLOUD API]';
console.log(`${logPrefix} Message dispatched to +${digits}${testMode ? ` (original: +${originalPhone})` : ''}`);
```

3. **Database Audit Enhancement** (store original phone in metadata):
```javascript
await WhatsAppMessage.create({
  orderId: order._id,
  phone: e164,
  templateName: 'order_confirmation',
  messageType: 'order_confirmed',
  status: waStatus,
  providerMessageId: dispatchResult.providerMessageId || '',
  messageBody: confirmationMsg,
  sentAt: dispatchResult.success ? new Date() : undefined,
  failedAt: dispatchResult.success ? undefined : new Date(),
  errorMessage: dispatchResult.error || '',
  rawResponse: dispatchResult.rawResponse,
  metadata: testMode ? {
    testMode: true,
    originalPhone: normalizeToE164(originalPhone).e164,
    testPhone: normalizeToE164(digits).e164
  } : undefined,
});
```

**Integration Points**:
- Uses existing `normalizeToE164` for all phone validation
- Uses existing `dispatchMetaMessage` for API calls (no changes needed)
- Uses existing `updateOrderNotificationStatus` for order updates
- Uses existing `WhatsAppMessage.create` for audit logging

**No Changes Required**:
- Function signature remains identical
- Return value structure unchanged
- Error handling unchanged
- Template fallback logic unchanged

---

## Data Model Changes

### WhatsAppMessage Model Enhancement

**Optional New Field**: `metadata` (Object)

Used to store additional context for test mode messages:

```javascript
metadata: {
  type: Object,
  required: false,
  default: undefined,
  description: 'Additional metadata for special message types (e.g., test mode tracking)'
}
```

**Test Mode Metadata Structure**:
```javascript
{
  testMode: true,
  originalPhone: "+919876543210",  // E.164 format
  testPhone: "+919760157991"        // E.164 format
}
```

**Backward Compatibility**: Existing messages without metadata continue functioning normally. Field is optional.

---

## Environment Variables

### New Environment Variables

| Variable | Required | Default | Format | Description |
|----------|----------|---------|--------|-------------|
| `ENABLE_ORDER_CONFIRMATION_TESTING` | No | `undefined` (disabled) | String: "true" or any other | Activates test mode when set to "true" (case-insensitive) |
| `TEST_PHONE_NUMBER` | No | `9760157991` | Phone number (any format) | Test recipient phone number, validated via normalizeToE164 |

### Configuration Example (.env)

**Production (Test Mode Disabled)**:
```env
# ENABLE_ORDER_CONFIRMATION_TESTING not set or set to anything other than "true"
```

**Development/Staging (Test Mode Enabled)**:
```env
ENABLE_ORDER_CONFIRMATION_TESTING=true
TEST_PHONE_NUMBER=9760157991
```

**Team Member Custom Test Number**:
```env
ENABLE_ORDER_CONFIRMATION_TESTING=true
TEST_PHONE_NUMBER=+91 98765 43210
```

---

## Execution Flow

### Normal Mode Flow

```
Order Created
    ↓
sendOrderConfirmationWhatsApp() called
    ↓
Extract customer phone from order
    ↓
Validate with normalizeToE164()
    ↓
isOrderConfirmationTestMode() → false
    ↓
Use customer phone as-is
    ↓
dispatchMetaMessage(customerPhone)
    ↓
Log with customer phone
    ↓
Save to database with customer phone
```

### Test Mode Flow

```
Order Created
    ↓
sendOrderConfirmationWhatsApp() called
    ↓
Extract customer phone from order (e.g., 9876543210)
    ↓
Validate with normalizeToE164() → originalPhone
    ↓
isOrderConfirmationTestMode() → true
    ↓
getTestPhoneNumber() → testPhone (9760157991)
    ↓
Override: digits = testPhone
    ↓
dispatchMetaMessage(testPhone)
    ↓
Log: "TEST MODE: Redirecting from originalPhone to testPhone"
    ↓
Save to database:
  - phone: testPhone (e164)
  - metadata: { testMode: true, originalPhone, testPhone }
    ↓
Order status updated (same as normal mode)
```

---

## Error Handling

### Invalid Test Phone Number

**Scenario**: `TEST_PHONE_NUMBER` contains invalid format (e.g., "abc123")

**Behavior**:
1. `getTestPhoneNumber()` calls `normalizeToE164("abc123")`
2. Returns `{ isValid: false }`
3. Logs warning: `"[WHATSAPP TEST] Invalid TEST_PHONE_NUMBER: abc123. Using default: 9760157991"`
4. Returns default: `normalizeToE164('9760157991').digits`
5. Message dispatch continues with default

**Rationale**: Fail-safe to prevent testing system from blocking operations.

### Test Mode API Failures

**Scenario**: Meta Cloud API rejects test phone number

**Behavior**:
- Same error handling as normal mode
- Error logged with test mode indicator
- Order status marked as "failed"
- Error recorded in `whatsappNotification.orderConfirmation.error`

**No Special Handling**: Test mode errors are treated identically to normal mode errors.

---

## Logging Strategy

### Startup Logging

When service initializes, log test mode status:

```javascript
// In service initialization or first order confirmation call
if (isOrderConfirmationTestMode()) {
  console.warn('⚠️  [WHATSAPP TEST MODE ACTIVE] Order confirmations will be sent to test number: ' + getTestPhoneNumber());
}
```

### Message Dispatch Logging

**Test Mode**:
```
🧪 [WHATSAPP TEST MODE] Redirecting order confirmation from +919876543210 to +919760157991
🧪 [WHATSAPP TEST MODE] Message dispatched to +919760157991 (original: +919876543210) (WAMID: wamid.ABC123)
```

**Normal Mode**:
```
✅ [WHATSAPP CLOUD API] Message dispatched to +919876543210 (WAMID: wamid.XYZ789)
```

### Log Format Guidelines

- Test mode uses 🧪 emoji and "TEST MODE" label
- Always include original phone when in test mode
- Use consistent format for phone numbers (+ prefix)
- Include provider message ID when available

---

## Security Considerations

### Data Privacy

- Original customer phone numbers are logged (same as current behavior)
- Test mode adds metadata to database but no additional PII exposure
- Console logs in test mode explicitly show redirection (useful for debugging)

**Recommendation**: In production, test mode should never be enabled. If enabled, ensure logs are secured.

### Access Control

- Test mode configuration requires server environment access (already secured)
- No API endpoints expose test mode status
- No client-side code changes needed

### API Abuse Prevention

- Test mode does not bypass rate limits
- Each test message consumes Meta API quota
- No mechanism to spam test number (relies on actual order creation)

---

## Testing Strategy

### Unit Tests

1. **Test Mode Detection**:
   - Verify "true" (various cases) activates test mode
   - Verify other values (false, undefined, 1, yes) do not activate
   - Verify whitespace handling

2. **Test Phone Resolution**:
   - Verify custom `TEST_PHONE_NUMBER` is used
   - Verify default is used when undefined
   - Verify invalid numbers fall back to default
   - Verify normalization is applied

3. **Message Content Preservation**:
   - Verify message body is identical in both modes
   - Verify customer name, order number, items preserved

4. **Logging Format**:
   - Verify test mode logs contain both phones
   - Verify normal mode logs contain only customer phone
   - Verify test mode marker appears in logs

### Integration Tests

1. **End-to-End Dispatch**:
   - Create test order with customer phone X
   - Enable test mode with test phone Y
   - Verify Meta API receives phone Y
   - Verify database records phone Y with metadata containing phone X

2. **Function Isolation**:
   - Enable test mode
   - Call `sendOrderShippedWhatsApp` with customer phone
   - Verify it uses customer phone (not redirected)
   - Call `sendOrderConfirmationWhatsApp`
   - Verify it uses test phone (redirected)

3. **Error Handling Parity**:
   - Simulate API failure in normal mode → capture error handling
   - Simulate API failure in test mode → verify identical handling

### Manual Testing Checklist

- [ ] Set `ENABLE_ORDER_CONFIRMATION_TESTING=true` in .env
- [ ] Create test order with real customer phone (e.g., 9123456789)
- [ ] Verify WhatsApp message received on test phone (9760157991)
- [ ] Verify message content shows correct customer name and order details
- [ ] Check database: verify `WhatsAppMessage` record has `metadata.originalPhone`
- [ ] Check logs: verify "TEST MODE" indicator and both phone numbers
- [ ] Disable test mode (remove env var or set to false)
- [ ] Create another test order
- [ ] Verify message sent to actual customer phone (not test phone)

---

## Deployment Strategy

### Staging Environment

1. Add to `.env`:
   ```env
   ENABLE_ORDER_CONFIRMATION_TESTING=true
   TEST_PHONE_NUMBER=9760157991
   ```

2. Restart Node.js service

3. Verify startup logs show test mode warning

4. Process test order and verify delivery to test number

### Production Environment

1. Ensure `.env` does NOT contain `ENABLE_ORDER_CONFIRMATION_TESTING=true`

2. If variable exists, remove it or set to any non-"true" value

3. Restart service

4. Verify startup logs do NOT show test mode warning

### Rollback Plan

If issues arise:
1. Disable test mode via environment variable
2. Restart service
3. System reverts to original behavior (no code changes needed)
4. No database migration required (metadata field is optional)

---

## Observability & Monitoring

### Key Metrics

- Count of messages sent in test mode (via database query on `metadata.testMode`)
- Test mode activation events (via log aggregation)
- Error rate comparison: test mode vs normal mode

### Recommended Queries

**Count Test Messages (MongoDB)**:
```javascript
db.whatsappmessages.countDocuments({ "metadata.testMode": true })
```

**Recent Test Messages**:
```javascript
db.whatsappmessages.find(
  { "metadata.testMode": true },
  { phone: 1, "metadata.originalPhone": 1, sentAt: 1, status: 1 }
).sort({ sentAt: -1 }).limit(10)
```

**Check If Test Mode Active** (via logs):
```bash
grep "WHATSAPP TEST MODE ACTIVE" logs/app.log
```

---

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system—essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Test Mode Activation

*For any* string value of the `ENABLE_ORDER_CONFIRMATION_TESTING` environment variable, test mode is activated if and only if the trimmed, lowercase value equals "true"

**Validates: Requirements 1.1, 1.2**

### Property 2: Phone Number Redirection

*For any* order with a customer phone number, when test mode is enabled, the dispatched phone number equals the test phone number, and when test mode is disabled, the dispatched phone number equals the normalized customer phone number

**Validates: Requirements 2.1, 2.3**

### Property 3: Message Content Preservation

*For any* order object, the message body content generated in test mode is identical to the message body content generated in normal mode (only the recipient phone number differs)

**Validates: Requirements 2.2**

### Property 4: Dual Phone Logging

*For any* order confirmation sent in test mode, the console log output contains both the original customer phone number and the test override phone number

**Validates: Requirements 3.1, 3.3**

### Property 5: Audit Trail Completeness

*For any* order confirmation sent in test mode, the WhatsAppMessage database record includes metadata containing both the original customer phone and the test phone in E.164 format

**Validates: Requirements 3.2**

### Property 6: Normal Mode Logging Simplicity

*For any* order confirmation sent in normal mode, the console log output contains only the customer phone number without test mode indicators

**Validates: Requirements 3.4**

### Property 7: Test Phone Configuration

*For any* value of the `TEST_PHONE_NUMBER` environment variable, if the value is a valid phone number format, then the system uses the normalized form of that number; otherwise, it uses the default (9760157991)

**Validates: Requirements 5.1, 5.2, 5.3, 5.4**

### Property 8: Phone Normalization Consistency

*For any* test phone number (configured or default), the final dispatched phone number is produced by passing it through the `normalizeToE164` function

**Validates: Requirements 5.4**

---

## Future Enhancements

### Potential Extensions (Not In Scope)

1. **Multi-Function Test Mode**: Extend to other WhatsApp functions (shipped, delivered, etc.)
2. **Test Number Rotation**: Support multiple test numbers for team testing
3. **Test Message Tagging**: Add visual prefix to message body (e.g., "[TEST]") 
4. **Test Mode API**: Admin panel toggle for test mode (supplement environment variable)
5. **Test Message History**: Dedicated UI for viewing test message audit trail

### Migration Path

If extended to other functions in the future:
1. Extract test mode detection into shared utility
2. Create generic `redirectPhoneInTestMode(originalPhone, functionName)` helper
3. Add function-specific test mode flags (e.g., `ENABLE_SHIPPING_TESTING`)

---

## Appendix

### Code Structure Summary

**New Helper Functions**:
- `isOrderConfirmationTestMode()`: Returns boolean indicating test mode state
- `getTestPhoneNumber()`: Returns validated test phone number

**Modified Functions**:
- `sendOrderConfirmationWhatsApp()`: Enhanced with test mode logic

**Unchanged Functions** (no modifications):
- `normalizeToE164()`
- `dispatchMetaMessage()`
- `updateOrderNotificationStatus()`
- `sendMetaTemplateMessage()`
- All other WhatsApp service functions

**Database Changes**:
- `WhatsAppMessage` model: Add optional `metadata` field (Object)

**Environment Variables**:
- `ENABLE_ORDER_CONFIRMATION_TESTING`: Test mode toggle
- `TEST_PHONE_NUMBER`: Test recipient number (optional, defaults to 9760157991)

### Estimated Implementation Effort

- Helper functions: 30 minutes
- Modify `sendOrderConfirmationWhatsApp`: 1 hour
- Database model update: 15 minutes
- Unit tests: 2 hours
- Integration tests: 1 hour
- Manual testing: 1 hour
- Documentation: 30 minutes

**Total: ~6 hours**

### Risk Assessment

| Risk | Likelihood | Impact | Mitigation |
|------|------------|--------|------------|
| Test mode accidentally enabled in production | Low | Medium | Clear documentation, explicit "true" string check, startup warning |
| Test phone number misconfigured | Medium | Low | Validation with fallback to default |
| Message content differs between modes | Low | High | Unit tests verify content identity |
| Test mode affects other functions | Very Low | Medium | Isolated to single function, integration tests verify |
| Database migration issues | Very Low | Low | Optional field, backward compatible |

---

## Conclusion

This design provides a robust, minimally invasive testing system for WhatsApp order confirmations. The implementation leverages environment variables for configuration, reuses existing validation logic, and maintains full backward compatibility. Comprehensive logging and database metadata ensure full observability of test operations.

The localized nature of changes (single function) and fail-safe defaults minimize risk while enabling effective testing workflows for development and QA teams.
