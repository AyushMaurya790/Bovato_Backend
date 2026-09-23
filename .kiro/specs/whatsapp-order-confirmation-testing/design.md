# Design Document: WhatsApp Order Confirmation Testing

## Overview

This feature adds a test mode to the WhatsApp order confirmation system, allowing developers to send order confirmation messages to a designated test phone number instead of actual customers. The feature is controlled by an environment variable and integrates seamlessly with the existing `whatsappService.js` without modifying order processing logic.

## Architecture

### Component Overview

The design modifies the existing `services/whatsappService.js` to support test mode through:

1. **Environment Configuration Module**: Reads and validates the `ENABLE_ORDER_CONFIRMATION_TESTING` environment variable
2. **Phone Number Override Logic**: Conditionally replaces customer phone numbers with the test number during message delivery
3. **Logging Enhancement**: Adds test mode indicators to console logs for visibility
4. **Audit Trail Preservation**: Ensures all test messages are logged with proper identification

### System Context

```
┌─────────────────────────────────────────────────────────────┐
│                    Order Creation Flow                       │
│  (COD Route / Razorpay Route / Webhook Handler)             │
└─────────────────┬───────────────────────────────────────────┘
                  │
                  ▼
┌─────────────────────────────────────────────────────────────┐
│         sendOrderConfirmationWhatsApp({order})               │
│                                                               │
│  ┌────────────────────────────────────────────────────────┐ │
│  │  1. Check deduplication (unless force=true)            │ │
│  │  2. Read ENABLE_ORDER_CONFIRMATION_TESTING env var     │ │
│  │  3. Determine recipient phone number:                  │ │
│  │     - If test mode enabled → +919760157991             │ │
│  │     - If test mode disabled → order.shippingAddress.phone│
│  │  4. Normalize phone to E.164 format                    │ │
│  │  5. Build message content (order details)              │ │
│  │  6. Attempt template delivery with fallbacks           │ │
│  │  7. Update order.whatsappNotification status           │ │
│  │  8. Create WhatsAppMessage audit record                │ │
│  │  9. Log result to console                              │ │
│  └────────────────────────────────────────────────────────┘ │
└─────────────────┬───────────────────────────────────────────┘
                  │
                  ▼
┌─────────────────────────────────────────────────────────────┐
│              Meta WhatsApp Cloud API                         │
│           (graph.facebook.com/v20.0)                         │
└─────────────────────────────────────────────────────────────┘
```

## Data Model

### Environment Variable

```javascript
// .env configuration
ENABLE_ORDER_CONFIRMATION_TESTING=true  // or false, 1, 0, yes, no
```

**Accepted Truthy Values** (case-insensitive):
- `"true"`, `"TRUE"`
- `"1"`
- `"yes"`, `"YES"`

**Accepted Falsy Values** (case-insensitive):
- `"false"`, `"FALSE"`
- `"0"`
- `"no"`, `"NO"`
- `""` (empty string)
- `undefined` (not set)

### Test Configuration Constants

```javascript
const TEST_PHONE_NUMBER = '9760157991';      // Raw format
const TEST_PHONE_E164 = '+919760157991';     // E.164 format
```

### Order WhatsApp Notification Status

The existing `order.whatsappNotification.orderConfirmation` structure remains unchanged:

```javascript
{
  status: 'sent' | 'failed' | 'pending',
  messageId: String,           // Provider message ID
  sentAt: Date,
  error: String,
  directWaUrl: String,
  customerWaUrl: String
}
```

### WhatsAppMessage Audit Record

Test messages create records in the `WhatsAppMessage` collection with the test phone number:

```javascript
{
  orderId: ObjectId,           // Reference to actual order
  phone: '+919760157991',      // Test phone number in E.164
  templateName: String,
  messageType: 'order_confirmed',
  status: 'sent' | 'failed',
  providerMessageId: String,
  messageBody: String,
  sentAt: Date,
  failedAt: Date,
  errorMessage: String,
  rawResponse: Object
}
```

## Interface Design

### Modified Function: `sendOrderConfirmationWhatsApp`

**Signature:**
```javascript
async function sendOrderConfirmationWhatsApp({ order, force = false })
```

**Parameters:**
- `order` (Object, required): The order object containing customer and order details
- `force` (Boolean, optional): If true, bypasses deduplication and resends confirmation

**Returns:**
```javascript
{
  success: Boolean,
  skipped: Boolean,              // true if deduplicated
  reason: String,                // 'already_sent' if deduplicated
  error: String,                 // Error message if failed
  providerMessageId: String,     // WhatsApp Cloud API message ID
  whatsappUrl: String,           // Direct WhatsApp link
  customerWhatsappUrl: String,   // Customer WhatsApp link
  adminWhatsappUrl: String,      // Admin WhatsApp link
  whatsappMessage: String        // Full message text
}
```

### New Helper Function: `isTestModeEnabled`

**Signature:**
```javascript
function isTestModeEnabled()
```

**Purpose:** Determines if test mode is active based on environment variable

**Returns:** `Boolean` - true if test mode is enabled, false otherwise

**Logic:**
```javascript
function isTestModeEnabled() {
  const value = (process.env.ENABLE_ORDER_CONFIRMATION_TESTING || '').toLowerCase().trim();
  return ['true', '1', 'yes'].includes(value);
}
```

### New Helper Function: `getRecipientPhone`

**Signature:**
```javascript
function getRecipientPhone(order, testMode = false)
```

**Purpose:** Returns the appropriate phone number based on test mode

**Parameters:**
- `order` (Object): The order object
- `testMode` (Boolean): Whether test mode is enabled

**Returns:** `String` - Phone number to use for message delivery

**Logic:**
```javascript
function getRecipientPhone(order, testMode = false) {
  if (testMode) {
    return '9760157991';  // Test phone number
  }
  return order.shippingAddress?.phone || order.contactInfo?.phone;
}
```

## Implementation Details

### 1. Test Mode Detection

Insert at the beginning of `sendOrderConfirmationWhatsApp`:

```javascript
// Determine if test mode is enabled
const testMode = isTestModeEnabled();

if (testMode) {
  console.log(`🧪 [WHATSAPP TEST MODE] Order confirmation will be sent to test number: +919760157991`);
}
```

### 2. Phone Number Override

Replace the phone extraction logic:

```javascript
// Before (current implementation):
const phone = order.shippingAddress?.phone || order.contactInfo?.phone;

// After (with test mode support):
const phone = getRecipientPhone(order, testMode);
```

### 3. Enhanced Logging

Add test mode indicators to existing logs:

```javascript
// Success log
if (testMode) {
  console.log(`✅ [WHATSAPP TEST MODE] Order #${orderNumber} confirmation sent to TEST NUMBER: +919760157991`);
} else {
  console.log(`✅ [WHATSAPP] Order #${orderNumber} confirmation sent to customer: ${e164}`);
}

// Failure log
if (testMode) {
  console.warn(`❌ [WHATSAPP TEST MODE] Order #${orderNumber} test confirmation failed:`, dispatchResult.error);
} else {
  console.warn(`❌ [WHATSAPP] Order #${orderNumber} confirmation failed:`, dispatchResult.error);
}
```

### 4. Audit Record Creation

The WhatsAppMessage record creation remains unchanged, naturally capturing the test phone number:

```javascript
await WhatsAppMessage.create({
  orderId: order._id,
  phone: e164,  // Will be +919760157991 in test mode
  templateName: 'order_confirmation',
  messageType: 'order_confirmed',
  status: waStatus,
  providerMessageId: dispatchResult.providerMessageId || '',
  messageBody: confirmationMsg,
  sentAt: dispatchResult.success ? new Date() : undefined,
  failedAt: dispatchResult.success ? undefined : new Date(),
  errorMessage: dispatchResult.error || '',
  rawResponse: dispatchResult.rawResponse,
});
```

### 5. Database Integrity

The order's phone number fields in the database are **never modified**. The test phone number is applied only at the point of API dispatch:

```javascript
// Order phone numbers remain unchanged
order.shippingAddress.phone;      // Original customer phone
order.contactInfo.phone;          // Original customer phone

// Override happens only during API call
const recipientForAPI = testMode ? '919760157991' : normalizeToE164(order.shippingAddress.phone).digits;
```

## Template Fallback Strategy

The existing template fallback chain remains unchanged and works identically in test mode:

1. **Primary Template**: `order_confirmation` (configured via `WHATSAPP_TEMPLATE_NAME` env var)
2. **Fallback Template**: `jaspers_market_order_confirmation_v1` (approved template)
3. **Universal Fallback**: `hello_world` (Meta's default approved template)

All templates are attempted with the test phone number in test mode.

## Error Handling

### Validation Errors

```javascript
// No phone number in order
if (!phone) {
  const error = testMode 
    ? 'Test phone number not configured' 
    : 'No recipient phone number on order';
  await updateOrderNotificationStatus(order, 'orderConfirmation', 'failed', null, error);
  return { success: false, error };
}

// Invalid phone format
if (!isValid) {
  const error = `Invalid phone number: ${phone}`;
  await updateOrderNotificationStatus(order, 'orderConfirmation', 'failed', null, error);
  return { success: false, error };
}
```

### API Errors

API errors are handled identically in test and production modes:

```javascript
// Captured from Meta Cloud API response
{
  success: false,
  error: 'Template does not exist or has not been approved',
  errorCode: 132001,
  dispatchedVia: 'Meta_Cloud_API_Failed'
}
```

### Network Errors

```javascript
// Timeout or network unreachable
catch (err) {
  const errorMessage = err.code === 'ECONNABORTED' 
    ? 'WhatsApp API request timeout' 
    : err.message;
  
  console.error(`[WHATSAPP ${testMode ? 'TEST MODE' : ''}] Network error:`, errorMessage);
  
  return {
    success: false,
    error: errorMessage,
    dispatchedVia: 'Network_Error'
  };
}
```

## Deduplication Logic

Deduplication works identically in test mode to prevent duplicate test messages:

```javascript
// Check if confirmation already sent
if (!force && order.whatsappNotification?.orderConfirmation?.status === 'sent') {
  const logPrefix = testMode ? '[WHATSAPP TEST MODE DEDUP]' : '[WHATSAPP DEDUP]';
  console.log(`${logPrefix} Order #${orderNumber} confirmation already sent. Skipping.`);
  return { success: true, skipped: true, reason: 'already_sent' };
}
```

Override with `force` parameter:
```javascript
await sendOrderConfirmationWhatsApp({ order, force: true });  // Bypasses deduplication
```

## Integration Points

### 1. COD Order Route

**Location**: `routes/orderRoutes.js` (COD order creation endpoint)

**Current Integration** (no changes needed):
```javascript
// After order creation
const newOrder = await order.save();

// Send WhatsApp confirmation (automatically uses test mode if enabled)
await sendOrderConfirmationWhatsApp({ order: newOrder });
```

### 2. Razorpay Verification Route

**Location**: `routes/orderRoutes.js` (Razorpay payment verification endpoint)

**Current Integration** (no changes needed):
```javascript
// After payment verification
order.paymentStatus = 'paid';
await order.save();

// Send WhatsApp confirmation (automatically uses test mode if enabled)
await sendOrderConfirmationWhatsApp({ order });
```

### 3. Razorpay Webhook Handler

**Location**: `routes/webhookRoutes.js` (payment.captured webhook)

**Current Integration** (no changes needed):
```javascript
// After payment capture
order.paymentStatus = 'paid';
await order.save();

// Send WhatsApp confirmation (automatically uses test mode if enabled)
await sendOrderConfirmationWhatsApp({ order });
```

**Key Design Principle**: No changes are required to any route handlers. Test mode is purely a configuration concern handled within `whatsappService.js`.

## Configuration Management

### Environment Variable Setup

**Development (.env)**:
```bash
# Enable test mode for development
ENABLE_ORDER_CONFIRMATION_TESTING=true
```

**Production (.env)**:
```bash
# Disable test mode in production (or omit entirely)
ENABLE_ORDER_CONFIRMATION_TESTING=false
# Or simply don't set it (defaults to disabled)
```

**Example File (.env.example)**:
```bash
# WhatsApp Testing Configuration
# Enable this to send all order confirmations to test number (9760157991)
# WARNING: NEVER enable in production! This will prevent customers from receiving messages.
# Accepted values: true, false, 1, 0, yes, no
# Default: false (disabled)
ENABLE_ORDER_CONFIRMATION_TESTING=false
```

## Security Considerations

### 1. Production Safety

- **Default State**: Test mode defaults to disabled when the environment variable is not set
- **Explicit Opt-In**: Test mode requires an explicit `true` value
- **Environment Isolation**: Production environments should never have `ENABLE_ORDER_CONFIRMATION_TESTING=true`

### 2. Data Privacy

- **No Data Modification**: Customer phone numbers in the database are never changed
- **Audit Trail**: Test messages are logged with the test phone number for clear identification
- **Real Order Data**: Test messages contain actual order details (for realistic testing) but go to controlled test number

### 3. Access Control

- **Environment Variable Control**: Only developers with server access can enable/disable test mode
- **No Runtime Toggle**: Test mode cannot be toggled via API to prevent accidental activation

## Performance Considerations

### Impact on Response Time

Test mode adds **~1-2ms overhead**:
- Environment variable read: <1ms (cached by Node.js)
- Conditional logic: <1ms
- Phone number override: <1ms

This overhead is negligible compared to the WhatsApp API call (~200-500ms).

### Database Impact

No additional database queries or writes are introduced. The same order update and WhatsAppMessage creation operations occur in both modes.

## Monitoring and Observability

### Console Logging

Test mode adds clear indicators to all logs:

```
🧪 [WHATSAPP TEST MODE] Order confirmation will be sent to test number: +919760157991
✅ [WHATSAPP TEST MODE] Order #ABCD1234 confirmation sent to TEST NUMBER: +919760157991
```

Production mode logs:
```
✅ [WHATSAPP] Order #ABCD1234 confirmation sent to customer: +919876543210
```

### Database Queries for Monitoring

**Query all test messages:**
```javascript
db.whatsappmessages.find({ phone: '+919760157991' })
```

**Count test messages by date:**
```javascript
db.whatsappmessages.aggregate([
  { $match: { phone: '+919760157991' } },
  { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$sentAt' } }, count: { $sum: 1 } } },
  { $sort: { _id: 1 } }
])
```

**Find orders with test confirmations:**
```javascript
db.whatsappmessages.find({ 
  phone: '+919760157991', 
  messageType: 'order_confirmed',
  status: 'sent'
}).sort({ sentAt: -1 })
```

## Testing Strategy

### Unit Tests

Test the core logic functions:

```javascript
describe('isTestModeEnabled', () => {
  it('should return true for truthy values', () => {
    process.env.ENABLE_ORDER_CONFIRMATION_TESTING = 'true';
    expect(isTestModeEnabled()).toBe(true);
    
    process.env.ENABLE_ORDER_CONFIRMATION_TESTING = 'TRUE';
    expect(isTestModeEnabled()).toBe(true);
    
    process.env.ENABLE_ORDER_CONFIRMATION_TESTING = '1';
    expect(isTestModeEnabled()).toBe(true);
    
    process.env.ENABLE_ORDER_CONFIRMATION_TESTING = 'yes';
    expect(isTestModeEnabled()).toBe(true);
  });
  
  it('should return false for falsy values', () => {
    process.env.ENABLE_ORDER_CONFIRMATION_TESTING = 'false';
    expect(isTestModeEnabled()).toBe(false);
    
    process.env.ENABLE_ORDER_CONFIRMATION_TESTING = '0';
    expect(isTestModeEnabled()).toBe(false);
    
    process.env.ENABLE_ORDER_CONFIRMATION_TESTING = '';
    expect(isTestModeEnabled()).toBe(false);
    
    delete process.env.ENABLE_ORDER_CONFIRMATION_TESTING;
    expect(isTestModeEnabled()).toBe(false);
  });
});

describe('getRecipientPhone', () => {
  const mockOrder = {
    shippingAddress: { phone: '9876543210' }
  };
  
  it('should return test number when test mode is enabled', () => {
    expect(getRecipientPhone(mockOrder, true)).toBe('9760157991');
  });
  
  it('should return customer phone when test mode is disabled', () => {
    expect(getRecipientPhone(mockOrder, false)).toBe('9876543210');
  });
});
```

### Integration Tests

Test the full flow with test mode enabled:

```javascript
describe('sendOrderConfirmationWhatsApp - Test Mode', () => {
  beforeEach(() => {
    process.env.ENABLE_ORDER_CONFIRMATION_TESTING = 'true';
  });
  
  afterEach(() => {
    delete process.env.ENABLE_ORDER_CONFIRMATION_TESTING;
  });
  
  it('should send confirmation to test number when test mode is enabled', async () => {
    const order = createMockOrder({ phone: '9876543210' });
    
    const result = await sendOrderConfirmationWhatsApp({ order });
    
    expect(result.success).toBe(true);
    
    // Verify WhatsAppMessage was created with test number
    const message = await WhatsAppMessage.findOne({ orderId: order._id });
    expect(message.phone).toBe('+919760157991');
  });
  
  it('should include real order details in test message', async () => {
    const order = createMockOrder({
      orderNumber: 'TEST123',
      totalPrice: 1500,
      items: [{ name: 'Product A', qty: 2 }]
    });
    
    const result = await sendOrderConfirmationWhatsApp({ order });
    
    const message = await WhatsAppMessage.findOne({ orderId: order._id });
    expect(message.messageBody).toContain('TEST123');
    expect(message.messageBody).toContain('1500');
    expect(message.messageBody).toContain('Product A');
  });
  
  it('should not modify order phone number in database', async () => {
    const order = createMockOrder({ phone: '9876543210' });
    
    await sendOrderConfirmationWhatsApp({ order });
    
    const updatedOrder = await Order.findById(order._id);
    expect(updatedOrder.shippingAddress.phone).toBe('9876543210');
  });
});
```

### Manual Testing Script

Create a test script for manual verification:

```javascript
// scripts/test-whatsapp-order-confirmation.js
const mongoose = require('mongoose');
const Order = require('../models/Order');
const { sendOrderConfirmationWhatsApp } = require('../services/whatsappService');

async function testOrderConfirmation() {
  await mongoose.connect(process.env.MONGODB_URI);
  
  // Enable test mode
  process.env.ENABLE_ORDER_CONFIRMATION_TESTING = 'true';
  
  // Create a test order
  const testOrder = await Order.create({
    orderNumber: 'TEST' + Date.now(),
    shippingAddress: {
      recipient_name: 'Test Customer',
      phone: '9999999999',  // Will be overridden by test number
      line1: '123 Test Street',
      city: 'Mumbai',
      state: 'Maharashtra',
      pincode: '400001'
    },
    orderItems: [
      { name: 'BOVATO Beard Oil', qty: 1, price: 599 },
      { name: 'BOVATO Face Wash', qty: 2, price: 299 }
    ],
    totalPrice: 1197,
    paymentMethod: 'COD'
  });
  
  console.log('📝 Created test order:', testOrder.orderNumber);
  
  // Send confirmation
  const result = await sendOrderConfirmationWhatsApp({ order: testOrder });
  
  console.log('📤 Send result:', result);
  
  if (result.success) {
    console.log('✅ Test confirmation sent to +919760157991');
    console.log('📱 Check WhatsApp on test device for message');
  } else {
    console.error('❌ Failed to send test confirmation:', result.error);
  }
  
  await mongoose.disconnect();
}

testOrderConfirmation();
```

## Rollback Strategy

If issues arise, test mode can be immediately disabled:

### Quick Disable
```bash
# Set in .env
ENABLE_ORDER_CONFIRMATION_TESTING=false
```

### Application Restart
```bash
# Restart Node.js process to reload environment variables
pm2 restart bovato-backend
# or
systemctl restart bovato-backend
```

### Code Rollback
If the feature needs to be completely removed, revert the changes to `whatsappService.js`. The feature is self-contained within:
- `isTestModeEnabled()` function (new)
- `getRecipientPhone()` function (new)
- Modified logic in `sendOrderConfirmationWhatsApp()` (isolated)

No database migrations or schema changes are required, so rollback is safe.

## Documentation Updates

### README.md

Add to the environment variables section:

```markdown
### WhatsApp Testing

- `ENABLE_ORDER_CONFIRMATION_TESTING`: Enable test mode for order confirmations
  - Accepted values: `true`, `false`, `1`, `0`, `yes`, `no`
  - Default: `false` (disabled)
  - **WARNING**: Never enable in production! Test mode sends all order confirmations to a fixed test number (9760157991) instead of actual customers.
```

### .env.example

Add test mode configuration:

```bash
# WhatsApp Order Confirmation Testing
# Enable to send all order confirmations to test number (9760157991) for development/testing
# WARNING: NEVER enable in production! Customers will not receive their confirmations.
# Accepted values: true, false, 1, 0, yes, no
# Default: false (disabled)
ENABLE_ORDER_CONFIRMATION_TESTING=false
```

### API Documentation (if applicable)

If you have API documentation, note that the `sendOrderConfirmationWhatsApp` function behavior changes based on the environment variable, but its interface remains the same.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system—essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Test Mode Environment Variable Interpretation

*For any* value of the `ENABLE_ORDER_CONFIRMATION_TESTING` environment variable, the system SHALL correctly classify it as enabled (for truthy values: "true", "TRUE", "1", "yes", "YES") or disabled (for all other values including undefined, empty string, "false", "FALSE", "0", "no", "NO").

**Validates: Requirements 1.1, 1.2, 1.3, 1.4, 1.5**

### Property 2: Test Phone Number Override in Test Mode

*For any* order when test mode is enabled, the recipient phone number used for message delivery SHALL be the test phone number (+919760157991), regardless of the customer phone number stored in the order.

**Validates: Requirements 2.1, 2.5**

### Property 3: Customer Phone Number Usage in Production Mode

*For any* order when test mode is disabled, the recipient phone number used for message delivery SHALL be the customer's actual phone number from the order.

**Validates: Requirements 6.1, 6.2, 9.4**

### Property 4: Message Content Accuracy

*For any* order (whether in test or production mode), the message content SHALL include the actual order number, formatted total amount, tracking URL, complete list of items, shipping address, payment method, and customer name from that specific order.

**Validates: Requirements 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7**

### Property 5: Template Delivery Fallback Chain

*For any* order confirmation delivery attempt, if the primary template fails, the system SHALL attempt the fallback template (jaspers_market_order_confirmation_v1), and if that fails, SHALL attempt the universal template (hello_world).

**Validates: Requirements 4.1, 4.2, 4.3**

### Property 6: Delivery Status Recording

*For any* message delivery attempt (success or failure), the system SHALL update the order's `whatsappNotification.orderConfirmation.status` field to reflect the result ("sent" for success, "failed" for failure).

**Validates: Requirements 4.6, 8.2**

### Property 7: Audit Log Creation

*For any* message delivery attempt (test or production mode), the system SHALL create a WhatsAppMessage record with the recipient phone number (test number in test mode), orderId reference, messageType "order_confirmed", and the delivery status.

**Validates: Requirements 4.5, 5.1, 5.2, 5.3**

### Property 8: Audit Log Completeness on Success

*For any* successful message delivery, the WhatsAppMessage record SHALL include the provider message ID from the Meta WhatsApp Cloud API.

**Validates: Requirements 5.4**

### Property 9: Audit Log Completeness on Failure

*For any* failed message delivery, the WhatsAppMessage record SHALL include the error message, and the system SHALL record the error message in both the order's `whatsappNotification.orderConfirmation.error` field and the console logs.

**Validates: Requirements 5.5, 8.1, 8.3, 8.4, 8.5**

### Property 10: Database Integrity Preservation

*For any* order, the phone number fields in the order document (shippingAddress.phone, contactInfo.phone) SHALL remain unchanged in the database after message delivery, regardless of whether test mode is enabled.

**Validates: Requirements 6.4, 6.5**

### Property 11: Deduplication in Test Mode

*For any* order that has `whatsappNotification.orderConfirmation.status` set to "sent", the system SHALL skip sending a duplicate test message and return a success response with `skipped: true` and `reason: "already_sent"`, unless the `force` parameter is true.

**Validates: Requirements 7.1, 7.3**

### Property 12: Force Parameter Override

*For any* order when the `force` parameter is true, the system SHALL send the message regardless of the current `whatsappNotification.orderConfirmation.status` value.

**Validates: Requirements 7.2**

### Property 13: Deduplication Logging

*For any* message delivery that is skipped due to deduplication, the system SHALL log the deduplication event to console with the order number.

**Validates: Requirements 7.4**

### Property 14: Test Mode Visibility Logging

*For any* message delivery attempt in test mode, the system SHALL log to console that test mode is enabled and messages are being sent to the test phone number.

**Validates: Requirements 5.6**

### Property 15: Default State Safety

*When* the `ENABLE_ORDER_CONFIRMATION_TESTING` environment variable is undefined or not set, the system SHALL default to disabled state (production mode).

**Validates: Requirements 6.3**

## Migration Plan

### Phase 1: Code Deployment

1. Add `isTestModeEnabled()` and `getRecipientPhone()` helper functions
2. Modify `sendOrderConfirmationWhatsApp()` to check test mode and override phone number
3. Enhance logging with test mode indicators
4. Update `.env.example` with test mode documentation

### Phase 2: Testing

1. Deploy to staging environment with `ENABLE_ORDER_CONFIRMATION_TESTING=true`
2. Create test orders via all three flows (COD, Razorpay, Webhook)
3. Verify messages arrive at +919760157991
4. Verify message content is accurate
5. Verify database integrity (customer phone numbers unchanged)
6. Verify audit logs are created correctly

### Phase 3: Production Deployment

1. Deploy to production with `ENABLE_ORDER_CONFIRMATION_TESTING` unset (defaults to disabled)
2. Monitor first 10-20 orders to ensure customers receive confirmations
3. Check logs for absence of test mode indicators
4. Verify WhatsAppMessage records show customer phone numbers

### Phase 4: Developer Onboarding

1. Update team documentation with test mode instructions
2. Train developers on enabling test mode for local development
3. Establish guidelines: test mode only in dev/staging, never in production

## Future Enhancements

### 1. Multiple Test Recipients

Support multiple test phone numbers for different team members:

```javascript
// Future enhancement
ENABLE_ORDER_CONFIRMATION_TESTING=true
TEST_PHONE_NUMBERS=9760157991,9876543210,9123456789
```

### 2. Test Mode Analytics

Add a dashboard section to view test message statistics:
- Number of test messages sent per day
- Template success rates in test mode
- Most common test scenarios

### 3. Test Mode Webhook Events

Optionally send test mode events to a webhook for external monitoring:
```javascript
// Future enhancement
TEST_MODE_WEBHOOK_URL=https://example.com/webhooks/test-messages
```

### 4. Conditional Test Mode

Enable test mode only for specific order criteria:
```javascript
// Future enhancement
ENABLE_ORDER_CONFIRMATION_TESTING=true
TEST_MODE_CONDITION=paymentMethod:COD  // Only test COD orders
```

## Conclusion

This design provides a robust, production-safe testing mechanism for WhatsApp order confirmations. The feature is:

- **Non-invasive**: No changes to order processing logic
- **Safe**: Defaults to disabled, requires explicit opt-in
- **Traceable**: Full audit trail with clear test mode indicators
- **Realistic**: Uses actual order data for comprehensive testing
- **Reversible**: Can be disabled instantly via environment variable

The implementation follows Node.js and Express.js best practices, maintains the existing service architecture, and integrates seamlessly with the current WhatsApp Cloud API integration.
