# Requirements Document: WhatsApp Order Confirmation Testing System

## Feature Overview

A testing system that allows controlled testing of WhatsApp order confirmation messages using an environment variable flag (`ENABLE_ORDER_CONFIRMATION_TESTING`). When enabled, order confirmation messages are redirected to a test phone number (9760157991) instead of the actual customer phone number, enabling safe testing in production-like environments without disturbing real customers.

## Target Users

- **Developers**: Testing WhatsApp integration during development
- **QA Engineers**: Verifying message content and delivery in staging environments
- **System Administrators**: Troubleshooting production issues without affecting customers

## Business Context

The BOVATO e-commerce platform sends automated WhatsApp order confirmations via Meta Cloud API. During development, testing, and troubleshooting, sending messages to real customer phone numbers is problematic:
- Confuses customers with test orders
- Wastes API credits
- Creates data privacy concerns
- Makes debugging difficult

This testing system provides a safe mechanism to test the complete message flow while redirecting delivery to a designated test number.

---

## Functional Requirements

### Requirement 1

**User Story:** As a developer, I want to enable test mode via an environment variable, so that I can test WhatsApp functionality without modifying code.

#### Acceptance Criteria

1. WHEN `ENABLE_ORDER_CONFIRMATION_TESTING` environment variable is set to "true" (case-insensitive) THEN the system SHALL activate test mode
2. WHEN `ENABLE_ORDER_CONFIRMATION_TESTING` is set to any other value or is undefined THEN the system SHALL operate in normal mode
3. WHEN test mode is activated THEN the system SHALL log the mode status at startup with a visible warning
4. WHEN the environment variable is changed THEN the system SHALL reflect the new mode after service restart

### Requirement 2

**User Story:** As a developer, I want order confirmation messages redirected to a test number in test mode, so that I can verify message delivery without affecting customers.

#### Acceptance Criteria

1. WHEN test mode is enabled AND an order confirmation is triggered THEN the system SHALL override the recipient phone number to 9760157991
2. WHEN test mode is enabled THEN the system SHALL preserve all other message content unchanged (customer name, order details, formatting)
3. WHEN test mode is disabled THEN the system SHALL send messages to the actual customer phone numbers
4. WHEN the test number is invalid or malformed THEN the system SHALL log an error and prevent message dispatch

### Requirement 3

**User Story:** As a QA engineer, I want the original customer phone number logged alongside test messages, so that I can trace which customer order triggered the test message.

#### Acceptance Criteria

1. WHEN a message is sent in test mode THEN the system SHALL log both the original customer phone and the test override number
2. WHEN a message is sent in test mode THEN the system SHALL include the original phone number in the database audit record
3. WHEN a message is sent in test mode THEN the console log SHALL clearly indicate "TEST MODE" and show both phone numbers
4. WHEN a message is sent in normal mode THEN the system SHALL log only the actual recipient phone number

### Requirement 4

**User Story:** As a system administrator, I want test mode to affect only order confirmation messages, so that other WhatsApp functionality remains unaffected during testing.

#### Acceptance Criteria

1. WHEN test mode is enabled THEN only the `sendOrderConfirmationWhatsApp` function SHALL redirect to the test number
2. WHEN test mode is enabled THEN order shipped, delivered, cancelled, and OTP messages SHALL use actual phone numbers
3. WHEN test mode is enabled THEN cart recovery messages SHALL use actual phone numbers
4. WHEN test mode is enabled THEN admin test messages SHALL use the specified phone number

### Requirement 5

**User Story:** As a developer, I want the test phone number to be configurable via environment variable, so that different team members can use their own test numbers.

#### Acceptance Criteria

1. WHEN `TEST_PHONE_NUMBER` environment variable is defined THEN the system SHALL use that number as the test recipient
2. WHEN `TEST_PHONE_NUMBER` is undefined THEN the system SHALL default to 9760157991
3. WHEN `TEST_PHONE_NUMBER` contains an invalid format THEN the system SHALL log a warning and fall back to the default
4. WHEN the test phone number is configured THEN the system SHALL validate and normalize it using the existing `normalizeToE164` function

### Requirement 6

**User Story:** As a QA engineer, I want the Meta Cloud API to actually dispatch messages in test mode, so that I can verify end-to-end delivery including network, API, and Meta services.

#### Acceptance Criteria

1. WHEN test mode is enabled THEN the system SHALL call the Meta Cloud API with the test phone number
2. WHEN test mode is enabled THEN the system SHALL record the provider message ID in the database
3. WHEN test mode is enabled THEN the system SHALL handle API errors the same way as normal mode
4. WHEN a test message is successfully sent THEN the order's `whatsappNotification.orderConfirmation` status SHALL be marked as "sent"

---

## Non-Functional Requirements

### Performance

- Test mode activation SHALL add less than 5ms overhead to message dispatch
- Environment variable lookup SHALL be cached at service startup

### Security

- Test mode SHALL NOT expose customer data beyond what is already logged in normal operation
- The test phone number SHALL be treated as sensitive configuration and not logged in production error messages sent to clients

### Maintainability

- The test mode implementation SHALL be localized to the `sendOrderConfirmationWhatsApp` function
- The implementation SHALL use minimal conditional logic to reduce complexity
- All test mode behavior SHALL be documented with inline comments

### Observability

- Test mode activation SHALL be logged at application startup
- Each test message dispatch SHALL be logged with clear "TEST MODE" indicator
- The database audit log SHALL distinguish test messages from normal messages

---

## Constraints

1. The implementation MUST NOT modify any existing function signatures
2. The implementation MUST NOT break compatibility with existing order processing workflows
3. The implementation MUST use the existing `normalizeToE164` function for phone number validation
4. The implementation MUST integrate with existing logging and audit mechanisms

---

## Dependencies

- Existing `whatsappService.js` module
- Environment variable system (process.env)
- Meta WhatsApp Cloud API
- WhatsAppMessage model for audit logging
- Order model for status tracking

---

## Success Criteria

1. Developers can enable test mode by setting `ENABLE_ORDER_CONFIRMATION_TESTING=true` in .env
2. Order confirmations are successfully delivered to the test number in test mode
3. All other WhatsApp message types continue functioning normally
4. Original customer phone numbers are preserved in logs for traceability
5. The implementation passes manual testing with real orders in a staging environment
