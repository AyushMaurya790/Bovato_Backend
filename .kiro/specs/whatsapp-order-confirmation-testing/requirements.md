# Requirements Document

## Introduction

This feature enables automated testing of WhatsApp order confirmation messages by allowing the system to send order confirmation notifications to a predefined test phone number when orders are placed. The feature can be enabled or disabled via an environment variable to prevent accidental testing in production and provide a controlled testing environment for WhatsApp automation workflows.

## Glossary

- **Order_Confirmation_System**: The backend service responsible for sending WhatsApp notifications when orders are confirmed
- **Test_Phone_Number**: The designated phone number (9760157991) that receives automated order confirmation messages for testing purposes
- **Environment_Variable**: A configuration parameter (ENABLE_ORDER_CONFIRMATION_TESTING) that controls whether the testing feature is active
- **Order_Placement**: The event when a new order is successfully created in the system
- **WhatsApp_Message**: A message sent via the Meta WhatsApp Cloud API to notify customers about order status
- **Production_Environment**: The live system environment where real customer orders are processed
- **Test_Environment**: A controlled environment used for validating system behavior before production deployment

## Requirements

### Requirement 1: Environment-Based Testing Control

**User Story:** As a developer, I want to enable or disable order confirmation testing via an environment variable, so that I can control when test messages are sent without modifying code.

#### Acceptance Criteria

1.1 THE Order_Confirmation_System SHALL read the ENABLE_ORDER_CONFIRMATION_TESTING environment variable at runtime

1.2 WHEN the ENABLE_ORDER_CONFIRMATION_TESTING environment variable is set to "true", THE Order_Confirmation_System SHALL enable test message delivery

1.3 WHEN the ENABLE_ORDER_CONFIRMATION_TESTING environment variable is set to "false" or is undefined, THE Order_Confirmation_System SHALL disable test message delivery

1.4 THE Order_Confirmation_System SHALL treat case-insensitive values "true", "TRUE", "1", and "yes" as enabled

1.5 THE Order_Confirmation_System SHALL treat all other values including empty string, "false", "FALSE", "0", and "no" as disabled

### Requirement 2: Test Phone Number Configuration

**User Story:** As a developer, I want to send test order confirmations to a specific phone number, so that I can verify WhatsApp automation without affecting real customers.

#### Acceptance Criteria

2.1 WHEN testing is enabled, THE Order_Confirmation_System SHALL send order confirmation messages to the Test_Phone_Number (9760157991)

2.2 THE Order_Confirmation_System SHALL normalize the Test_Phone_Number to E.164 format (+919760157991) before sending

2.3 THE Order_Confirmation_System SHALL validate that the Test_Phone_Number is a valid Indian mobile number

2.4 IF the Test_Phone_Number fails validation, THEN THE Order_Confirmation_System SHALL log an error and skip test message delivery

2.5 THE Order_Confirmation_System SHALL use the Test_Phone_Number regardless of the actual customer phone number in the order

### Requirement 3: Order Confirmation Message Content

**User Story:** As a developer, I want test messages to contain realistic order information, so that I can validate the complete message formatting and content structure.

#### Acceptance Criteria

3.1 WHEN sending a test order confirmation, THE Order_Confirmation_System SHALL include the actual order number from the order record

3.2 WHEN sending a test order confirmation, THE Order_Confirmation_System SHALL include the actual total amount formatted as currency

3.3 WHEN sending a test order confirmation, THE Order_Confirmation_System SHALL include the tracking URL pointing to the real order

3.4 WHEN sending a test order confirmation, THE Order_Confirmation_System SHALL include the complete list of items from the order

3.5 WHEN sending a test order confirmation, THE Order_Confirmation_System SHALL include the actual shipping address from the order

3.6 WHEN sending a test order confirmation, THE Order_Confirmation_System SHALL include the actual payment method from the order

3.7 WHEN sending a test order confirmation, THE Order_Confirmation_System SHALL use the customer name from the order for personalization

### Requirement 4: Test Message Delivery Behavior

**User Story:** As a developer, I want test messages to follow the same delivery workflow as production messages, so that testing accurately represents production behavior.

#### Acceptance Criteria

4.1 WHEN testing is enabled and an order is placed, THE Order_Confirmation_System SHALL attempt template-based delivery via Meta WhatsApp Cloud API

4.2 WHEN the primary template fails, THE Order_Confirmation_System SHALL attempt the fallback template (jaspers_market_order_confirmation_v1)

4.3 WHEN both templates fail, THE Order_Confirmation_System SHALL attempt the universal hello_world template

4.4 WHEN all template attempts fail, THE Order_Confirmation_System SHALL log the failure with error details

4.5 THE Order_Confirmation_System SHALL record the test message delivery attempt in the WhatsAppMessage collection

4.6 THE Order_Confirmation_System SHALL update the order's whatsappNotification.orderConfirmation status based on delivery result

### Requirement 5: Test Message Logging and Traceability

**User Story:** As a developer, I want test messages to be logged with clear identification, so that I can distinguish them from production messages and troubleshoot issues.

#### Acceptance Criteria

5.1 WHEN creating a WhatsAppMessage record for a test delivery, THE Order_Confirmation_System SHALL set the phone field to +919760157991

5.2 WHEN creating a WhatsAppMessage record for a test delivery, THE Order_Confirmation_System SHALL include the actual orderId reference

5.3 WHEN creating a WhatsAppMessage record for a test delivery, THE Order_Confirmation_System SHALL set messageType to "order_confirmed"

5.4 WHEN creating a WhatsAppMessage record for a test delivery, THE Order_Confirmation_System SHALL record the provider message ID if delivery succeeds

5.5 WHEN creating a WhatsAppMessage record for a test delivery, THE Order_Confirmation_System SHALL record error messages if delivery fails

5.6 THE Order_Confirmation_System SHALL log to console when test mode is enabled and messages are being sent to the Test_Phone_Number

### Requirement 6: Production Safety Controls

**User Story:** As a developer, I want to ensure test messages never go to real customers in production, so that customer experience is not impacted by testing activities.

#### Acceptance Criteria

6.1 WHEN testing is disabled, THE Order_Confirmation_System SHALL use the customer's actual phone number from the order

6.2 WHEN testing is disabled, THE Order_Confirmation_System SHALL not send messages to the Test_Phone_Number

6.3 THE Order_Confirmation_System SHALL default to disabled state when the ENABLE_ORDER_CONFIRMATION_TESTING variable is not set

6.4 THE Order_Confirmation_System SHALL not modify the original order's phone number fields in the database

6.5 THE Order_Confirmation_System SHALL apply the test phone number override only during message delivery

### Requirement 7: Deduplication with Testing

**User Story:** As a developer, I want the deduplication logic to work correctly with test messages, so that multiple test messages are not sent for the same order.

#### Acceptance Criteria

7.1 WHEN testing is enabled and an order already has orderConfirmation status set to "sent", THE Order_Confirmation_System SHALL skip sending a duplicate test message

7.2 WHEN the force parameter is true, THE Order_Confirmation_System SHALL send the test message regardless of previous delivery status

7.3 WHEN skipping due to deduplication, THE Order_Confirmation_System SHALL return success response with skipped flag and reason "already_sent"

7.4 WHEN skipping due to deduplication, THE Order_Confirmation_System SHALL log the deduplication event with order number

### Requirement 8: Error Handling for Test Messages

**User Story:** As a developer, I want clear error messages when test delivery fails, so that I can quickly diagnose and fix issues.

#### Acceptance Criteria

8.1 WHEN the Meta WhatsApp Cloud API returns an error during test delivery, THE Order_Confirmation_System SHALL capture the error code and message

8.2 WHEN test delivery fails, THE Order_Confirmation_System SHALL set the whatsappNotification.orderConfirmation.status to "failed"

8.3 WHEN test delivery fails, THE Order_Confirmation_System SHALL record the error message in whatsappNotification.orderConfirmation.error

8.4 WHEN test delivery fails, THE Order_Confirmation_System SHALL log the failure to console with order number and error details

8.5 WHEN test delivery fails, THE Order_Confirmation_System SHALL return a failure response with error details

8.6 IF the WhatsApp API is unreachable, THEN THE Order_Confirmation_System SHALL handle the network error gracefully and log the timeout

### Requirement 9: Integration with Existing Order Workflow

**User Story:** As a developer, I want the testing feature to integrate seamlessly with existing order creation flows, so that no changes are needed to order processing logic.

#### Acceptance Criteria

9.1 WHEN an order is created via the COD order route and testing is enabled, THE Order_Confirmation_System SHALL send the confirmation to the Test_Phone_Number

9.2 WHEN an order is created via the Razorpay verification route and testing is enabled, THE Order_Confirmation_System SHALL send the confirmation to the Test_Phone_Number

9.3 WHEN a payment is captured via webhook and testing is enabled, THE Order_Confirmation_System SHALL send the confirmation to the Test_Phone_Number

9.4 WHEN testing is disabled, THE Order_Confirmation_System SHALL send confirmations to actual customer phone numbers as before

9.5 THE Order_Confirmation_System SHALL not alter the order creation, validation, or payment verification logic

### Requirement 10: Environment Variable Documentation

**User Story:** As a developer, I want clear documentation of the testing environment variable, so that team members understand how to use the feature.

#### Acceptance Criteria

10.1 THE system documentation SHALL include the ENABLE_ORDER_CONFIRMATION_TESTING variable in the .env.example file

10.2 THE documentation SHALL specify accepted values: "true", "false", "1", "0", "yes", "no"

10.3 THE documentation SHALL specify the default behavior when the variable is not set (disabled)

10.4 THE documentation SHALL specify the test phone number (9760157991) and its purpose

10.5 THE documentation SHALL include warnings about not enabling this feature in production environments
