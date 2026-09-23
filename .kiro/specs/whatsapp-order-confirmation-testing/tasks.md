# Implementation Plan: WhatsApp Order Confirmation Testing

## Overview

This implementation adds a test mode to the existing WhatsApp order confirmation system in `services/whatsappService.js`. The feature allows developers to send order confirmation messages to a designated test phone number (+919760157991) instead of actual customers, controlled by the `ENABLE_ORDER_CONFIRMATION_TESTING` environment variable. The implementation preserves all existing functionality and requires no changes to route handlers.

## Tasks

- [ ] 1. Add environment variable configuration
  - Update `.env.example` file with `ENABLE_ORDER_CONFIRMATION_TESTING` documentation
  - Add clear warning comments about not enabling in production
  - Document accepted values (true, false, 1, 0, yes, no) and default behavior
  - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5_

- [ ] 2. Implement test mode detection logic
  - [ ] 2.1 Create `isTestModeEnabled()` helper function
    - Read `ENABLE_ORDER_CONFIRMATION_TESTING` environment variable
    - Implement case-insensitive parsing for truthy values: "true", "TRUE", "1", "yes", "YES"
    - Return false for all other values including undefined, empty string, and falsy values
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5_
  
  - [ ]* 2.2 Write unit tests for `isTestModeEnabled()`
    - **Property 1: Test Mode Environment Variable Interpretation**
    - **Validates: Requirements 1.1, 1.2, 1.3, 1.4, 1.5**
    - Test all truthy values return true
    - Test all falsy values return false
    - Test undefined returns false (default state)
    - Test case insensitivity for all values

- [ ] 3. Implement phone number override logic
  - [ ] 3.1 Create `getRecipientPhone()` helper function
    - Accept order object and testMode boolean as parameters
    - Return test phone number (9760157991) when testMode is true
    - Return customer phone from order.shippingAddress.phone or order.contactInfo.phone when testMode is false
    - Handle missing phone number fields gracefully
    - _Requirements: 2.1, 2.5, 6.1, 6.2_
  
  - [ ]* 3.2 Write unit tests for `getRecipientPhone()`
    - **Property 2: Test Phone Number Override in Test Mode**
    - **Property 3: Customer Phone Number Usage in Production Mode**
    - **Validates: Requirements 2.1, 2.5, 6.1, 6.2**
    - Test returns test number when test mode enabled
    - Test returns customer phone when test mode disabled
    - Test handles missing phone fields

- [ ] 4. Modify `sendOrderConfirmationWhatsApp()` function
  - [ ] 4.1 Add test mode detection at function start
    - Call `isTestModeEnabled()` to determine if test mode is active
    - Store result in testMode variable for use throughout function
    - _Requirements: 1.1, 1.2, 1.3_
  
  - [ ] 4.2 Replace phone extraction logic with test mode support
    - Replace direct phone extraction with `getRecipientPhone(order, testMode)` call
    - Ensure phone number override happens before E.164 normalization
    - Verify original order phone fields are never modified
    - _Requirements: 2.1, 2.5, 6.4, 6.5_
  
  - [ ] 4.3 Enhance logging with test mode indicators
    - Add test mode log at function start when test mode is enabled
    - Update success log to indicate test mode and test number
    - Update failure log to indicate test mode
    - Update deduplication log to indicate test mode
    - _Requirements: 5.6, 7.4_
  
  - [ ]* 4.4 Write integration tests for `sendOrderConfirmationWhatsApp()` with test mode
    - **Property 4: Message Content Accuracy**
    - **Property 7: Audit Log Creation**
    - **Property 10: Database Integrity Preservation**
    - **Validates: Requirements 3.1-3.7, 5.1-5.3, 6.4, 6.5**
    - Test message sent to test number when test mode enabled
    - Test message contains actual order details (number, total, items, address)
    - Test WhatsAppMessage record created with test phone number
    - Test order phone fields remain unchanged in database

- [ ] 5. Checkpoint - Verify test mode core functionality
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 6. Implement template fallback chain with test mode
  - [ ] 6.1 Verify template fallback logic works with test phone number
    - Confirm primary template (order_confirmation) attempts delivery to test number
    - Confirm fallback template (jaspers_market_order_confirmation_v1) attempts delivery to test number
    - Confirm universal template (hello_world) attempts delivery to test number
    - Ensure template fallback chain remains unchanged from production behavior
    - _Requirements: 4.1, 4.2, 4.3_
  
  - [ ]* 6.2 Write integration tests for template fallback with test mode
    - **Property 5: Template Delivery Fallback Chain**
    - **Validates: Requirements 4.1, 4.2, 4.3**
    - Test fallback chain executes correctly with test number
    - Test each template receives test phone number

- [ ] 7. Implement delivery status tracking
  - [ ] 7.1 Verify order notification status updates work in test mode
    - Confirm orderConfirmation status set to "sent" on success
    - Confirm orderConfirmation status set to "failed" on failure
    - Confirm messageId recorded on success
    - Confirm error message recorded on failure
    - _Requirements: 4.6, 8.2, 8.3, 8.4, 8.5_
  
  - [ ]* 7.2 Write integration tests for delivery status tracking
    - **Property 6: Delivery Status Recording**
    - **Property 8: Audit Log Completeness on Success**
    - **Property 9: Audit Log Completeness on Failure**
    - **Validates: Requirements 4.6, 5.4, 5.5, 8.1-8.5**
    - Test success status updates correctly
    - Test failure status updates correctly
    - Test provider message ID recorded
    - Test error messages recorded and logged

- [ ] 8. Implement deduplication with test mode support
  - [ ] 8.1 Verify deduplication logic works in test mode
    - Confirm duplicate test messages are skipped when status is "sent"
    - Confirm force parameter bypasses deduplication
    - Confirm deduplication returns success response with skipped flag
    - Add test mode indicators to deduplication logs
    - _Requirements: 7.1, 7.2, 7.3, 7.4_
  
  - [ ]* 8.2 Write integration tests for deduplication in test mode
    - **Property 11: Deduplication in Test Mode**
    - **Property 12: Force Parameter Override**
    - **Property 13: Deduplication Logging**
    - **Validates: Requirements 7.1, 7.2, 7.3, 7.4**
    - Test duplicate test messages are prevented
    - Test force parameter allows resending
    - Test deduplication response structure
    - Test deduplication logs correctly

- [ ] 9. Verify integration with existing order workflows
  - [ ] 9.1 Test COD order route integration
    - Create test COD order with test mode enabled
    - Verify confirmation sent to test number
    - Verify no changes needed to route handler code
    - _Requirements: 9.1, 9.5_
  
  - [ ] 9.2 Test Razorpay verification route integration
    - Create test Razorpay order with test mode enabled
    - Verify confirmation sent to test number
    - Verify no changes needed to route handler code
    - _Requirements: 9.2, 9.5_
  
  - [ ] 9.3 Test webhook payment capture integration
    - Simulate payment capture webhook with test mode enabled
    - Verify confirmation sent to test number
    - Verify no changes needed to webhook handler code
    - _Requirements: 9.3, 9.5_
  
  - [ ]* 9.4 Write integration tests for order workflow integration
    - **Property 15: Default State Safety**
    - **Validates: Requirements 6.3, 9.1-9.5**
    - Test all three order creation flows work with test mode
    - Test test mode disabled by default when env var not set
    - Test production mode sends to customer numbers

- [ ] 10. Implement error handling for test mode
  - [ ] 10.1 Add phone number validation for test mode
    - Validate test phone number format (E.164 normalization)
    - Log validation errors with test mode indicators
    - Update order notification status on validation failure
    - _Requirements: 2.2, 2.3, 2.4_
  
  - [ ] 10.2 Enhance API error handling for test mode
    - Capture Meta WhatsApp Cloud API error codes and messages
    - Record errors in whatsappNotification.orderConfirmation.error field
    - Log API errors to console with test mode indicators
    - Handle network timeouts gracefully
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6_
  
  - [ ]* 10.3 Write tests for error handling
    - Test validation error handling in test mode
    - Test API error handling in test mode
    - Test network timeout handling
    - Test error logging includes test mode indicators

- [ ] 11. Create manual testing script
  - [ ] 11.1 Write test script for manual verification
    - Create script at `scripts/test-whatsapp-order-confirmation.js`
    - Enable test mode programmatically
    - Create realistic test order with sample data
    - Call sendOrderConfirmationWhatsApp with test order
    - Log results and instructions to check WhatsApp device
    - _Requirements: All requirements - manual end-to-end test_

- [ ] 12. Final checkpoint - Verify complete implementation
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional and can be skipped for faster MVP
- All test-related sub-tasks are optional as this is primarily a configuration feature
- The feature is self-contained within `whatsappService.js` and requires no changes to routes
- Test mode defaults to disabled for production safety (Requirement 6.3)
- Database integrity is preserved - customer phone numbers are never modified (Requirements 6.4, 6.5)
- Each task references specific requirements for traceability
- Property tests validate universal correctness properties from the design document
- Manual testing script provides end-to-end validation on actual WhatsApp infrastructure

## Task Dependency Graph

```json
{
  "waves": [
    {
      "id": 0,
      "tasks": ["1"]
    },
    {
      "id": 1,
      "tasks": ["2.1", "3.1"]
    },
    {
      "id": 2,
      "tasks": ["2.2", "3.2", "4.1"]
    },
    {
      "id": 3,
      "tasks": ["4.2", "4.3"]
    },
    {
      "id": 4,
      "tasks": ["4.4", "6.1", "7.1", "8.1"]
    },
    {
      "id": 5,
      "tasks": ["6.2", "7.2", "8.2", "10.1", "10.2"]
    },
    {
      "id": 6,
      "tasks": ["9.1", "9.2", "9.3", "10.3"]
    },
    {
      "id": 7,
      "tasks": ["9.4", "11.1"]
    }
  ]
}
```
