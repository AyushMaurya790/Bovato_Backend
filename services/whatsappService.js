// services/whatsappService.js
// Production-Ready Meta WhatsApp Cloud API Service for BOVATO E-Commerce
const axios = require('axios');
const WhatsAppMessage = require('../models/WhatsAppMessage');
const WhatsAppSetting = require('../models/WhatsAppSetting');
const Lead = require('../models/Lead');

/**
 * Normalize phone number into E.164 format and return validated breakdown
 * Example outputs:
 *   e164: "+919876543210"
 *   digits: "919876543210" (format used by Meta Cloud API)
 *   countryCode: "+91"
 */
function normalizeToE164(rawPhone, defaultCountryCode = '+91') {
  if (!rawPhone) return { isValid: false, e164: '', digits: '', countryCode: defaultCountryCode };

  let str = String(rawPhone).trim();
  // Strip out spaces, dashes, brackets
  str = str.replace(/[\s\-\(\)]/g, '');

  let cleanDigits = str.replace(/[^0-9]/g, '');
  let countryCode = defaultCountryCode;
  let digits = cleanDigits;

  // Handle India numbers (+91)
  if (cleanDigits.length === 10) {
    digits = '91' + cleanDigits;
    countryCode = '+91';
  } else if (cleanDigits.length === 11 && cleanDigits.startsWith('0')) {
    digits = '91' + cleanDigits.slice(1);
    countryCode = '+91';
  } else if (cleanDigits.length === 12 && cleanDigits.startsWith('91')) {
    digits = cleanDigits;
    countryCode = '+91';
  }

  const e164 = '+' + digits;
  const isValid = digits.length >= 10 && digits.length <= 15;

  return {
    isValid,
    e164,
    digits,
    countryCode,
  };
}

/**
 * Dynamic resolution of Meta WhatsApp credentials:
 * 1. Queries database (WhatsAppSetting) first for live admin overrides
 * 2. Falls back to process.env variables
 */
async function getWhatsAppConfig() {
  let dbSettings = null;
  try {
    dbSettings = await WhatsAppSetting.findOne().select('+accessToken');
  } catch (err) {
    console.warn('[WHATSAPP] Failed to query settings from database:', err.message);
  }

  const phoneNumberId =
    process.env.WHATSAPP_PHONE_NUMBER_ID ||
    dbSettings?.phoneNumberId?.trim() ||
    '';

  const businessAccountId =
    process.env.WHATSAPP_BUSINESS_ACCOUNT_ID ||
    dbSettings?.businessAccountId?.trim() ||
    '';

  const accessToken =
    process.env.WHATSAPP_ACCESS_TOKEN ||
    dbSettings?.accessToken?.trim() ||
    '';

  const verifyToken =
    process.env.WHATSAPP_VERIFY_TOKEN ||
    dbSettings?.verifyToken?.trim() ||
    'bovato_whatsapp_verify_token_2026';

  const apiVersion =
    process.env.WHATSAPP_API_VERSION ||
    dbSettings?.apiVersion?.trim() ||
    'v25.0';

  const isEnabled = dbSettings ? dbSettings.isEnabled : true;

  return {
    phoneNumberId,
    businessAccountId,
    accessToken,
    verifyToken,
    apiVersion,
    isEnabled,
    hasToken: Boolean(accessToken && !accessToken.includes('PUT_MY_') && !accessToken.includes('your_')),
  };
}

/**
 * Dispatch Meta WhatsApp Message
 * Handles real Meta Cloud API dispatch with automatic safe fallback simulation
 */
async function dispatchMetaMessage({
  toDigits,
  bodyText,
  templatePayload = null,
}) {
  const config = await getWhatsAppConfig();

  if (!config.isEnabled) {
    console.log(`⏸️ [WHATSAPP DISABLED] Message to +${toDigits} suppressed (integration disabled in Admin Settings)`);
    return {
      success: false,
      error: 'WhatsApp integration is currently disabled in Admin Settings.',
      dispatchedVia: 'Disabled',
    };
  }

  // Real Meta Cloud API Dispatch
  if (config.hasToken && config.phoneNumberId) {
    try {
      const url = `https://graph.facebook.com/${config.apiVersion}/${config.phoneNumberId}/messages`;
      const payload = templatePayload
        ? {
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: toDigits,
            type: 'template',
            template: templatePayload,
          }
        : {
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: toDigits,
            type: 'text',
            text: { preview_url: true, body: bodyText },
          };

      const res = await axios.post(url, payload, {
        headers: {
          Authorization: `Bearer ${config.accessToken}`,
          'Content-Type': 'application/json',
        },
        timeout: 10000,
      });

      const providerMessageId = res.data?.messages?.[0]?.id || `wamid.META_${Date.now()}`;
      console.log(`✅ [WHATSAPP CLOUD API] Message dispatched to +${toDigits} (WAMID: ${providerMessageId})`);

      return {
        success: true,
        providerMessageId,
        dispatchedVia: 'Meta_Cloud_API',
        rawResponse: res.data,
      };
    } catch (err) {
      const metaError = err.response?.data?.error;
      const parsedError = metaError?.message || err.message;
      const errorCode = metaError?.code;

      console.warn(`⚠️ [WHATSAPP CLOUD API ERROR] Code ${errorCode || 'N/A'}: ${parsedError}`);

      return {
        success: false,
        error: parsedError,
        errorCode,
        dispatchedVia: 'Meta_Cloud_API_Failed',
        rawResponse: err.response?.data || null,
      };
    }
  }

  return {
    success: false,
    error: 'WhatsApp access token or phone number ID is missing',
    dispatchedVia: 'Not_Dispatched',
  };
}

/**
 * Helper to update order.whatsappNotification status safely in MongoDB and memory
 */
async function updateOrderNotificationStatus(order, eventKey, status, messageId = null, error = null) {
  try {
    const OrderModel = require('../models/Order');
    const updateObj = {
      [`whatsappNotification.${eventKey}.status`]: status,
      [`whatsappNotification.${eventKey}.messageId`]: messageId || null,
      [`whatsappNotification.${eventKey}.sentAt`]: status === 'sent' ? new Date() : null,
      [`whatsappNotification.${eventKey}.error`]: error || null,
    };

    if (order._id) {
      await OrderModel.findByIdAndUpdate(order._id, { $set: updateObj });
    }

    if (order.whatsappNotification) {
      order.whatsappNotification[eventKey] = {
        status,
        messageId: messageId || null,
        sentAt: status === 'sent' ? new Date() : null,
        error: error || null,
      };
    }
  } catch (err) {
    console.warn(`[WHATSAPP] Failed to update order notification status:`, err.message);
  }
}

/**
 * Dispatch Meta WhatsApp Template Message via Official Cloud API
 */
async function sendMetaTemplateMessage({
  toDigits,
  templateName,
  languageCode = 'en',
  bodyParams = [],
  headerParams = [],
  buttonParams = [],
}) {
  const components = [];

  if (headerParams && headerParams.length > 0) {
    components.push({
      type: 'header',
      parameters: headerParams.map((p) => (typeof p === 'object' ? p : { type: 'text', text: String(p !== undefined && p !== null ? p : '') })),
    });
  }

  if (bodyParams && bodyParams.length > 0) {
    components.push({
      type: 'body',
      parameters: bodyParams.map((p) => (typeof p === 'object' ? p : { type: 'text', text: String(p !== undefined && p !== null ? p : '') })),
    });
  }

  if (buttonParams && buttonParams.length > 0) {
    buttonParams.forEach((btn, index) => {
      components.push({
        type: 'button',
        sub_type: btn.sub_type || 'url',
        index: String(index),
        parameters: btn.parameters || [{ type: 'text', text: String(btn.text || '') }],
      });
    });
  }

  const templatePayload = {
    name: templateName,
    language: { code: languageCode },
    components,
  };

  let res = await dispatchMetaMessage({
    toDigits,
    templatePayload,
  });

  // Language fallback: If languageCode 'en' fails with 132001 (not translated in that lang), try 'en_US'
  if (!res.success && res.errorCode === 132001 && languageCode === 'en') {
    templatePayload.language.code = 'en_US';
    res = await dispatchMetaMessage({
      toDigits,
      templatePayload,
    });
  }

  return res;
}

/**
 * 1. Send WhatsApp Order Confirmation via Meta Cloud API
 * Template: order_confirmation
 * Variables: {{1}} = Order Number, {{2}} = Formatted Total, {{3}} = Tracking URL
 */
async function sendOrderConfirmationWhatsApp({ order, force = false }) {
  if (!order) return { success: false, error: 'Order object is required' };

  if (!force && order.whatsappNotification?.orderConfirmation?.status === 'sent') {
    console.log(`[WHATSAPP DEDUP] Order #${order.orderNumber || order._id} confirmation already sent. Skipping.`);
    return { success: true, skipped: true, reason: 'already_sent' };
  }

  const phone = order.shippingAddress?.phone || order.contactInfo?.phone;
  if (!phone) {
    const error = 'No recipient phone number on order';
    await updateOrderNotificationStatus(order, 'orderConfirmation', 'failed', null, error);
    return { success: false, error };
  }

  const { digits, e164, isValid } = normalizeToE164(phone);
  if (!isValid) {
    const error = `Invalid phone number: ${phone}`;
    await updateOrderNotificationStatus(order, 'orderConfirmation', 'failed', null, error);
    return { success: false, error };
  }

  const customerName = order.shippingAddress?.recipient_name || order.shippingAddress?.name || 'Customer';
  const orderNumber = order.orderNumber || String(order._id).slice(-8).toUpperCase();
  const formattedTotal = order.formattedTotal || `₹${order.totalPrice || 0}`;
  const trackingUrl = order.trackingLink || `https://www.bovato.in/orders/${orderNumber}`;
  const paymentMethodUpper = (order.paymentMethod || 'COD').toUpperCase();

  const items = order.orderItems || order.items || [];
  const itemsText = items.map(i => `  • ${i.name} × ${i.qty || 1} (₹${i.price})`).join('\n') || '  • BOVATO Grooming Essentials';

  const addressText = [
    order.shippingAddress?.line1 || order.shippingAddress?.address || '',
    order.shippingAddress?.city || '',
    order.shippingAddress?.state || '',
    order.shippingAddress?.pincode || order.shippingAddress?.pin || '',
  ].filter(Boolean).join(', ');

  // Rich confirmation message for customer
  const confirmationMsg = `🌿 *BOVATO — Order Confirmed!* 🌿\n\nHi ${customerName} 👋,\nThank you for choosing *BOVATO*! Your order has been placed successfully.\n\n🛍️ *Order Number:* #${orderNumber}\n💰 *Total Amount:* ${formattedTotal}\n💳 *Payment Method:* ${paymentMethodUpper}\n\n📦 *Items Ordered:*\n${itemsText}\n\n📍 *Delivery Address:*\n${addressText}\n\n🚚 *Shipment:* Registered via Shiprocket\n${order.awbCode ? `📦 *AWB Tracking:* ${order.awbCode}\n` : ''}🌐 *Live Tracking:* ${trackingUrl}\n\nOur team is packing your order with utmost care. If you have any questions or need grooming advice, reply directly to this chat! ✨`;

  // WhatsApp link to send confirmation to BOVATO Official (+91 83686 20200)
  const bovatoOfficialWaUrl = `https://wa.me/918368620200?text=${encodeURIComponent(
    `🌿 *BOVATO — Order Confirmation* 🌿\n\nHi BOVATO! I have placed Order #${orderNumber}.\n\n👤 *Customer:* ${customerName}\n📱 *Phone:* ${phone}\n💰 *Total:* ${formattedTotal} (${paymentMethodUpper})\n\n📦 *Items:*\n${itemsText}\n\n📍 *Delivery Address:*\n${addressText}\n\nPlease confirm my order and share shipment tracking updates here! 🚀`
  )}`;

  // Direct WhatsApp link to message the customer
  const customerWaUrl = `https://wa.me/${digits}?text=${encodeURIComponent(confirmationMsg)}`;

  // Try Meta Cloud API template dispatch if configured
  let dispatchResult = { success: false, error: 'Template dispatch deferred' };
  try {
    // Summary of items for template parameter {{3}}
    const itemsSummary = items.map(i => `${i.name} x ${i.qty || 1}`).join(', ') || 'BOVATO Grooming Essentials';

    // Send order_confirmation template
    dispatchResult = await sendMetaTemplateMessage({
      toDigits: digits,
      templateName: process.env.WHATSAPP_TEMPLATE_NAME || 'order_confirmation',
      languageCode: process.env.WHATSAPP_TEMPLATE_LANG || process.env.WHATSAPP_TEMPLATE_LANGUAGE || 'en',
      bodyParams: [customerName, orderNumber, itemsSummary, trackingUrl],
    });
  } catch (metaErr) {
    console.warn('[WHATSAPP] Meta template attempt note:', metaErr.message);
  }

  const waStatus = dispatchResult.success ? 'sent' : 'failed';

  await updateOrderNotificationStatus(
    order,
    'orderConfirmation',
    waStatus,
    dispatchResult.providerMessageId,
    dispatchResult.error
  );

  order.whatsappUrl = bovatoOfficialWaUrl;
  order.customerWhatsappUrl = customerWaUrl;
  order.adminWhatsappUrl = bovatoOfficialWaUrl;
  order.whatsappMessage = confirmationMsg;

  try {
    const OrderModel = require('../models/Order');
    if (order._id) {
      await OrderModel.findByIdAndUpdate(order._id, {
        $set: {
          whatsappUrl: bovatoOfficialWaUrl,
          customerWhatsappUrl: customerWaUrl,
          adminWhatsappUrl: bovatoOfficialWaUrl,
          whatsappMessage: confirmationMsg,
          'whatsappNotification.orderConfirmation.directWaUrl': bovatoOfficialWaUrl,
          'whatsappNotification.orderConfirmation.customerWaUrl': customerWaUrl,
        },
      });
    }
    if (order.whatsappNotification?.orderConfirmation) {
      order.whatsappNotification.orderConfirmation.directWaUrl = bovatoOfficialWaUrl;
      order.whatsappNotification.orderConfirmation.customerWaUrl = customerWaUrl;
    }
  } catch (syncErr) {
    console.warn('[WHATSAPP] Failed to sync direct WhatsApp link to order:', syncErr.message);
  }

  try {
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
    });
  } catch (err) {
    console.warn('[WHATSAPP] Failed to record order confirmation audit log:', err.message);
  }

  return {
    ...dispatchResult,
    whatsappUrl: bovatoOfficialWaUrl,
    customerWhatsappUrl: customerWaUrl,
    adminWhatsappUrl: bovatoOfficialWaUrl,
    whatsappMessage: confirmationMsg,
  };
}

/**
 * 2. Send WhatsApp Order Shipped Notification via Meta Cloud API
 * Template: order_shipped
 * Variables: {{1}} = Order Number, {{2}} = AWB Code, {{3}} = Tracking URL
 */
async function sendOrderShippedWhatsApp({ order, force = false }) {
  if (!order) return { success: false, error: 'Order object is required' };

  if (!force && order.whatsappNotification?.shipped?.status === 'sent') {
    console.log(`[WHATSAPP DEDUP] Order #${order.orderNumber || order._id} shipped notification already sent. Skipping.`);
    return { success: true, skipped: true, reason: 'already_sent' };
  }

  const phone = order.shippingAddress?.phone || order.contactInfo?.phone;
  if (!phone) {
    const error = 'No recipient phone number on order';
    await updateOrderNotificationStatus(order, 'shipped', 'failed', null, error);
    return { success: false, error };
  }

  const { digits, e164, isValid } = normalizeToE164(phone);
  if (!isValid) {
    const error = `Invalid phone number: ${phone}`;
    await updateOrderNotificationStatus(order, 'shipped', 'failed', null, error);
    return { success: false, error };
  }

  const orderNumber = order.orderNumber || String(order._id).slice(-8).toUpperCase();
  const awb = order.awbCode || order.trackingNumber || 'Available upon dispatch';
  const trackingUrl = order.trackingLink || `https://www.bovato.in/orders/${orderNumber}`;

  let dispatchResult = await sendMetaTemplateMessage({
    toDigits: digits,
    templateName: 'order_shipped',
    languageCode: process.env.WHATSAPP_TEMPLATE_LANG || 'en',
    bodyParams: [orderNumber, awb, trackingUrl],
  });

  const waStatus = dispatchResult.success ? 'sent' : 'failed';

  await updateOrderNotificationStatus(
    order,
    'shipped',
    waStatus,
    dispatchResult.providerMessageId,
    dispatchResult.error
  );

  const courier = order.courierName || 'Shiprocket Partner';
  const customerName = order.shippingAddress?.recipient_name || 'Customer';
  const shippedMsg = `🚀 *BOVATO — Order Dispatched!* 📦\n\nHi ${customerName} 👋,\nYour BOVATO order *#${orderNumber}* has been shipped and is on its way!\n\n🚚 *Courier Partner:* ${courier}\n🏷️ *AWB Tracking:* ${awb}\n🌐 *Track Shipment:* ${trackingUrl}\n\nThank you for choosing BOVATO! 🌿`;
  const directWaUrl = `https://wa.me/${digits}?text=${encodeURIComponent(shippedMsg)}`;

  try {
    const OrderModel = require('../models/Order');
    if (order._id) {
      await OrderModel.findByIdAndUpdate(order._id, {
        $set: {
          whatsappUrl: directWaUrl,
          'whatsappNotification.shipped.directWaUrl': directWaUrl,
        },
      });
    }
    order.whatsappUrl = directWaUrl;
    if (order.whatsappNotification?.shipped) {
      order.whatsappNotification.shipped.directWaUrl = directWaUrl;
    }
  } catch (syncErr) {
    console.warn('[WHATSAPP] Failed to sync direct WhatsApp link to order:', syncErr.message);
  }

  try {
    await WhatsAppMessage.create({
      orderId: order._id,
      phone: e164,
      templateName: 'order_shipped',
      messageType: 'order_shipped',
      status: waStatus,
      providerMessageId: dispatchResult.providerMessageId || '',
      messageBody: shippedMsg,
      sentAt: dispatchResult.success ? new Date() : undefined,
      failedAt: dispatchResult.success ? undefined : new Date(),
      errorMessage: dispatchResult.error || '',
      rawResponse: dispatchResult.rawResponse,
    });
  } catch (err) {
    console.warn('[WHATSAPP] Failed to record order shipped audit log:', err.message);
  }

  return {
    ...dispatchResult,
    whatsappUrl: directWaUrl,
  };
}

/**
 * 3. Send WhatsApp Order Out For Delivery Notification via Meta Cloud API
 * Template: order_out_for_delivery
 * Variables: {{1}} = Order Number, {{2}} = Tracking URL
 */
async function sendOrderOutForDeliveryWhatsApp({ order, force = false }) {
  if (!order) return { success: false, error: 'Order object is required' };

  if (!force && order.whatsappNotification?.outForDelivery?.status === 'sent') {
    console.log(`[WHATSAPP DEDUP] Order #${order.orderNumber || order._id} out-for-delivery alert already sent. Skipping.`);
    return { success: true, skipped: true, reason: 'already_sent' };
  }

  const phone = order.shippingAddress?.phone || order.contactInfo?.phone;
  if (!phone) {
    const error = 'No recipient phone number on order';
    await updateOrderNotificationStatus(order, 'outForDelivery', 'failed', null, error);
    return { success: false, error };
  }

  const { digits, e164, isValid } = normalizeToE164(phone);
  if (!isValid) {
    const error = `Invalid phone number: ${phone}`;
    await updateOrderNotificationStatus(order, 'outForDelivery', 'failed', null, error);
    return { success: false, error };
  }

  const orderNumber = order.orderNumber || String(order._id).slice(-8).toUpperCase();
  const trackingUrl = order.trackingLink || `https://www.bovato.in/orders/${orderNumber}`;

  let dispatchResult = await sendMetaTemplateMessage({
    toDigits: digits,
    templateName: 'order_out_for_delivery',
    languageCode: process.env.WHATSAPP_TEMPLATE_LANG || 'en',
    bodyParams: [orderNumber, trackingUrl],
  });

  const waStatus = dispatchResult.success ? 'sent' : 'failed';

  await updateOrderNotificationStatus(
    order,
    'outForDelivery',
    waStatus,
    dispatchResult.providerMessageId,
    dispatchResult.error
  );

  try {
    await WhatsAppMessage.create({
      orderId: order._id,
      phone: e164,
      templateName: 'order_out_for_delivery',
      messageType: 'order_out_for_delivery',
      status: waStatus,
      providerMessageId: dispatchResult.providerMessageId || '',
      messageBody: `Order #${orderNumber} is Out For Delivery | Track: ${trackingUrl}`,
      sentAt: dispatchResult.success ? new Date() : undefined,
      failedAt: dispatchResult.success ? undefined : new Date(),
      errorMessage: dispatchResult.error || '',
      rawResponse: dispatchResult.rawResponse,
    });
  } catch (err) {
    console.warn('[WHATSAPP] Failed to record out-for-delivery audit log:', err.message);
  }

  return dispatchResult;
}

/**
 * 4. Send WhatsApp Order Delivered Notification via Meta Cloud API
 * Template: order_delivered
 * Variables: {{1}} = Order Number
 */
async function sendOrderDeliveredWhatsApp({ order, force = false }) {
  if (!order) return { success: false, error: 'Order object is required' };

  if (!force && order.whatsappNotification?.delivered?.status === 'sent') {
    console.log(`[WHATSAPP DEDUP] Order #${order.orderNumber || order._id} delivered notification already sent. Skipping.`);
    return { success: true, skipped: true, reason: 'already_sent' };
  }

  const phone = order.shippingAddress?.phone || order.contactInfo?.phone;
  if (!phone) {
    const error = 'No recipient phone number on order';
    await updateOrderNotificationStatus(order, 'delivered', 'failed', null, error);
    return { success: false, error };
  }

  const { digits, e164, isValid } = normalizeToE164(phone);
  if (!isValid) {
    const error = `Invalid phone number: ${phone}`;
    await updateOrderNotificationStatus(order, 'delivered', 'failed', null, error);
    return { success: false, error };
  }

  const orderNumber = order.orderNumber || String(order._id).slice(-8).toUpperCase();

  let dispatchResult = await sendMetaTemplateMessage({
    toDigits: digits,
    templateName: 'order_delivered',
    languageCode: process.env.WHATSAPP_TEMPLATE_LANG || 'en',
    bodyParams: [orderNumber],
  });

  const waStatus = dispatchResult.success ? 'sent' : 'failed';

  await updateOrderNotificationStatus(
    order,
    'delivered',
    waStatus,
    dispatchResult.providerMessageId,
    dispatchResult.error
  );

  try {
    await WhatsAppMessage.create({
      orderId: order._id,
      phone: e164,
      templateName: 'order_delivered',
      messageType: 'order_delivered',
      status: waStatus,
      providerMessageId: dispatchResult.providerMessageId || '',
      messageBody: `🎉 BOVATO — Order Delivered! Order #${orderNumber} has been successfully delivered. We hope you enjoy your new BOVATO products! Feel free to leave us a review or reply here for assistance. ✨🌿`,
      sentAt: dispatchResult.success ? new Date() : undefined,
      failedAt: dispatchResult.success ? undefined : new Date(),
      errorMessage: dispatchResult.error || '',
      rawResponse: dispatchResult.rawResponse,
    });
  } catch (err) {
    console.warn('[WHATSAPP] Failed to record delivered audit log:', err.message);
  }

  return dispatchResult;
}

/**
 * 5. Send WhatsApp Order Cancelled Notification via Meta Cloud API
 * Template: order_cancelled
 * Variables: {{1}} = Order Number
 */
async function sendOrderCancelledWhatsApp({ order, force = false }) {
  if (!order) return { success: false, error: 'Order object is required' };

  if (!force && order.whatsappNotification?.cancelled?.status === 'sent') {
    console.log(`[WHATSAPP DEDUP] Order #${order.orderNumber || order._id} cancellation notification already sent. Skipping.`);
    return { success: true, skipped: true, reason: 'already_sent' };
  }

  const phone = order.shippingAddress?.phone || order.contactInfo?.phone;
  if (!phone) {
    const error = 'No recipient phone number on order';
    await updateOrderNotificationStatus(order, 'cancelled', 'failed', null, error);
    return { success: false, error };
  }

  const { digits, e164, isValid } = normalizeToE164(phone);
  if (!isValid) {
    const error = `Invalid phone number: ${phone}`;
    await updateOrderNotificationStatus(order, 'cancelled', 'failed', null, error);
    return { success: false, error };
  }

  const orderNumber = order.orderNumber || String(order._id).slice(-8).toUpperCase();

  let dispatchResult = await sendMetaTemplateMessage({
    toDigits: digits,
    templateName: 'order_cancelled',
    languageCode: process.env.WHATSAPP_TEMPLATE_LANG || 'en',
    bodyParams: [orderNumber],
  });

  const waStatus = dispatchResult.success ? 'sent' : 'failed';

  await updateOrderNotificationStatus(
    order,
    'cancelled',
    waStatus,
    dispatchResult.providerMessageId,
    dispatchResult.error
  );

  try {
    await WhatsAppMessage.create({
      orderId: order._id,
      phone: e164,
      templateName: 'order_cancelled',
      messageType: 'order_cancelled',
      status: waStatus,
      providerMessageId: dispatchResult.providerMessageId || '',
      messageBody: `Order #${orderNumber} Cancelled`,
      sentAt: dispatchResult.success ? new Date() : undefined,
      failedAt: dispatchResult.success ? undefined : new Date(),
      errorMessage: dispatchResult.error || '',
      rawResponse: dispatchResult.rawResponse,
    });
  } catch (err) {
    console.warn('[WHATSAPP] Failed to record cancelled audit log:', err.message);
  }

  return dispatchResult;
}

/**
 * Send Automated Order Status Notification (Delegates to dedicated template dispatchers)
 */
async function sendOrderNotification({ order, eventType = 'confirmed', customMessage = null }) {
  if (!order) return { success: false, error: 'Order object is required' };

  const cleanEvent = String(eventType).toLowerCase().trim();

  // If no custom message provided, delegate directly to the official Meta Template handlers
  if (!customMessage) {
    if (cleanEvent === 'confirmed') return sendOrderConfirmationWhatsApp({ order });
    if (cleanEvent === 'shipped') return sendOrderShippedWhatsApp({ order });
    if (cleanEvent === 'out_for_delivery' || cleanEvent === 'outfordelivery') return sendOrderOutForDeliveryWhatsApp({ order });
    if (cleanEvent === 'delivered') return sendOrderDeliveredWhatsApp({ order });
    if (cleanEvent === 'cancelled') return sendOrderCancelledWhatsApp({ order });
  }

  const validEvents = ['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled', 'out_for_delivery'];
  if (!validEvents.includes(cleanEvent)) {
    return { success: false, error: `Invalid order event type: ${eventType}` };
  }

  // 1. STRICT EVENT DEDUPLICATION CHECK
  // Prevent sending duplicate notifications for the exact same event
  const messageType = `order_${cleanEvent}`;
  const existingLog = await WhatsAppMessage.findOne({
    orderId: order._id,
    messageType,
    status: { $in: ['sent', 'delivered', 'read', 'pending'] },
  });

  if (existingLog) {
    console.log(`[WHATSAPP DEDUP] Order #${order._id} already received '${cleanEvent}' alert. Skipping duplicate.`);
    return {
      success: true,
      skipped: true,
      reason: 'duplicate',
      existingMessageId: existingLog._id,
      providerMessageId: existingLog.providerMessageId,
    };
  }

  const phone = order.shippingAddress?.phone || order.contactInfo?.phone;
  if (!phone) {
    console.warn(`[WHATSAPP] Cannot send order notification: Order #${order._id} has no phone number`);
    return { success: false, error: 'No phone number on order' };
  }

  const { digits, e164, isValid } = normalizeToE164(phone);
  if (!isValid) {
    console.warn(`[WHATSAPP] Invalid phone number for order #${order._id}: ${phone}`);
    return { success: false, error: 'Invalid phone number format' };
  }

  const recipientName =
    order.shippingAddress?.recipient_name ||
    `${order.shippingAddress?.firstName || ''} ${order.shippingAddress?.lastName || ''}`.trim() ||
    'Customer';

  const orderNumber = String(order._id).slice(-8).toUpperCase();
  const total = order.totalPrice || order.total || 0;
  const paymentMethod = (order.paymentMethod || 'COD').toUpperCase();
  const siteUrl = 'https://bovato.in';
  const trackingLink = `${siteUrl}/track`;
  const courier = order.courierName || 'Shiprocket Partner';
  const awb = order.awbCode || order.trackingNumber || 'Available upon dispatch';

  // Construct message text based on order event
  let messageText = '';

  if (customMessage) {
    messageText = customMessage;
  } else {
    switch (cleanEvent) {
      case 'confirmed':
        messageText = `✨ *BOVATO — Order Confirmed!* ✨

Hi ${recipientName} 👋,
Thank you for shopping with *BOVATO*. Your order has been placed successfully!

📦 *Order Details:*
• *Order ID:* #${orderNumber}
• *Payment Method:* ${paymentMethod}
• *Total Amount:* ₹${total}

📍 *Delivery Address:*
${order.shippingAddress?.line1 || order.shippingAddress?.address || ''}, ${order.shippingAddress?.city || ''} - ${order.shippingAddress?.pincode || ''}

🚚 *Shipment & Tracking:*
Your shipment is being prepared for dispatch via Shiprocket. Track live updates here:
${trackingLink}

Feel free to reply to this message if you have any questions. Thank you for choosing BOVATO! 🌿`;
        break;

      case 'processing':
        messageText = `📦 *BOVATO — Order In Processing*

Hi ${recipientName} 👋,
Your BOVATO order *#${orderNumber}* is currently being packed with utmost care at our fulfillment center.

Our team is performing quality checks before courier dispatch. You will receive an AWB tracking update as soon as the courier partner picks it up! 🌿`;
        break;

      case 'shipped':
        messageText = `🚀 *BOVATO — Order Shipped!*

Hi ${recipientName} 👋,
Exciting news! Your order *#${orderNumber}* has been handed over to our courier partner and is on its way to you!

🚚 *Shipment Details:*
• *Courier Partner:* ${courier}
• *AWB Tracking No:* ${awb}
• *Estimated Delivery:* 3-5 Business Days

🔗 *Live Tracking Link:*
${trackingLink}

Keep your phone reachable for delivery coordination. Thank you for shopping with BOVATO! 🌿`;
        break;

      case 'delivered':
        messageText = `🎉 *BOVATO — Order Delivered!*

Hi ${recipientName} 👋,
Your order *#${orderNumber}* has been successfully delivered! 

We hope you enjoy your new BOVATO products. If you loved your purchase, feel free to leave us a review or reply here if you need any skincare tips or assistance. Have a glowing day! ✨🌿`;
        break;

      case 'cancelled':
        messageText = `⚠️ *BOVATO — Order Cancelled*

Hi ${recipientName},
Your BOVATO order *#${orderNumber}* has been cancelled as requested.

If you already made an online payment, your refund has been initiated and will reflect in your account within 5-7 business days.

If you have any questions, please reply directly to this message.`;
        break;

      default:
        messageText = `Hi ${recipientName} 👋, your BOVATO order *#${orderNumber}* status has been updated to *${cleanEvent.toUpperCase()}*.`;
    }
  }

  let dispatchResult = await dispatchMetaMessage({
    toDigits: digits,
    bodyText: messageText,
  });

  // If text message fails due to Meta 24-hour service window limit (code 131047 / template required),
  // automatically dispatch approved Meta template so notification still reaches customer's WhatsApp!
  if (!dispatchResult.success && (dispatchResult.errorCode === 131047 || String(dispatchResult.error).toLowerCase().includes('template'))) {
    console.log(`[WHATSAPP] 24-hour customer care window active for +${digits}. Falling back to Meta template message...`);
    const templateDispatch = await dispatchMetaMessage({
      toDigits: digits,
      templatePayload: {
        name: 'hello_world',
        language: { code: 'en_US' },
      },
    });

    if (templateDispatch.success) {
      dispatchResult = {
        ...templateDispatch,
        dispatchedVia: 'Meta_Cloud_API_Template_Fallback',
      };
      console.log(`✅ [WHATSAPP] Order #${order._id} confirmation delivered via template to +${digits}`);
    }
  }

  const waStatus = dispatchResult.success ? 'sent' : 'failed';
  const directWaUrl = `https://wa.me/${digits}?text=${encodeURIComponent(messageText)}`;

  try {
    await WhatsAppMessage.create({
      orderId: order._id,
      phone: e164,
      templateName: `order_${cleanEvent}`,
      messageType,
      status: waStatus,
      providerMessageId: dispatchResult.providerMessageId || '',
      messageBody: messageText,
      sentAt: dispatchResult.success ? new Date() : undefined,
      failedAt: dispatchResult.success ? undefined : new Date(),
      errorMessage: dispatchResult.error || '',
      rawResponse: dispatchResult.rawResponse,
    });
  } catch (err) {
    console.warn('[WHATSAPP] Failed to record order notification in DB:', err.message);
  }

  return {
    success: dispatchResult.success,
    providerMessageId: dispatchResult.providerMessageId,
    whatsappUrl: directWaUrl,
    messageText,
    dispatchedVia: dispatchResult.dispatchedVia,
    error: dispatchResult.error,
  };
}

/**
 * 2. Send Admin Test WhatsApp Message
 * Allows admin to verify Meta Cloud API connectivity directly from Admin Panel
 */
async function sendTestMessage({ toPhone, messageText }) {
  if (!toPhone) return { success: false, error: 'Recipient phone number is required' };

  const { digits, e164, isValid } = normalizeToE164(toPhone);
  if (!isValid) {
    return { success: false, error: 'Invalid phone number format. Please enter a valid 10-15 digit mobile number.' };
  }

  const text = messageText && messageText.trim()
    ? messageText.trim()
    : `👋 Hello from BOVATO! This is a test message dispatched via the official Meta WhatsApp Cloud API at ${new Date().toLocaleTimeString()}. Integration is working perfectly! ✨`;

  const dispatchResult = await dispatchMetaMessage({
    toDigits: digits,
    bodyText: text,
  });

  const waStatus = dispatchResult.success ? 'sent' : 'failed';
  const directWaUrl = `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;

  // Record audit message
  let messageId = null;
  try {
    const msgDoc = await WhatsAppMessage.create({
      phone: e164,
      templateName: 'admin_test_dispatch',
      messageType: 'test_message',
      status: waStatus,
      providerMessageId: dispatchResult.providerMessageId || '',
      messageBody: text,
      sentAt: dispatchResult.success ? new Date() : undefined,
      failedAt: dispatchResult.success ? undefined : new Date(),
      errorMessage: dispatchResult.error || '',
      rawResponse: dispatchResult.rawResponse,
    });
    messageId = msgDoc._id;
  } catch (err) {
    console.warn('[WHATSAPP] Failed to log test message to DB:', err.message);
  }

  // Update WhatsAppSetting test timestamp & status
  try {
    await WhatsAppSetting.updateOne(
      {},
      {
        $set: {
          lastTestedAt: new Date(),
          lastTestStatus: dispatchResult.success ? 'SUCCESS' : 'FAILED',
          lastTestError: dispatchResult.error || '',
        },
      }
    );
  } catch {
    // ignore
  }

  return {
    success: dispatchResult.success,
    messageId,
    providerMessageId: dispatchResult.providerMessageId,
    whatsappUrl: directWaUrl,
    dispatchedVia: dispatchResult.dispatchedVia,
    error: dispatchResult.error,
    rawResponse: dispatchResult.rawResponse,
  };
}

/**
 * 3. Send WhatsApp Verification OTP
 */
async function sendWhatsAppOTP({ lead, otp }) {
  if (!lead || !lead.phone) return { success: false, error: 'Invalid lead' };

  const { digits, e164 } = normalizeToE164(lead.phone);
  const customerName = lead.name && lead.name.trim() ? lead.name.trim() : 'Customer';

  const messageText = `Hi ${customerName} 👋
Your BOVATO verification code is: *${otp}*

🔒 This code is valid for 5 minutes.
Please do not share this OTP with anyone.`;

  const dispatchResult = await dispatchMetaMessage({
    toDigits: digits,
    bodyText: messageText,
  });

  const waStatus = dispatchResult.success ? 'sent' : 'failed';
  const directWaUrl = `https://wa.me/${digits}?text=${encodeURIComponent(messageText)}`;

  await WhatsAppMessage.create({
    leadId: lead._id,
    phone: e164,
    templateName: 'otp_verification',
    messageType: 'otp',
    status: waStatus,
    providerMessageId: dispatchResult.providerMessageId || '',
    messageBody: messageText,
    sentAt: dispatchResult.success ? new Date() : undefined,
    failedAt: dispatchResult.success ? undefined : new Date(),
    errorMessage: dispatchResult.error || '',
    rawResponse: dispatchResult.rawResponse,
  });

  return {
    success: dispatchResult.success,
    providerMessageId: dispatchResult.providerMessageId,
    whatsappUrl: directWaUrl,
    dispatchedVia: dispatchResult.dispatchedVia,
  };
}

/**
 * 4. Send Lead Welcome Offer Message
 */
async function sendLeadWelcomeOffer({
  lead,
  couponCode = 'BOVATO10',
  websiteLink = 'http://localhost:8080',
}) {
  if (!lead || !lead.phone) return { success: false, error: 'Invalid lead' };

  if (lead.consentGiven === false) {
    console.warn(`[WHATSAPP CONSENT REQUIRED] Cannot send message: lead ${lead._id} did not grant consent`);
    return { success: false, error: 'User consent was not provided' };
  }

  const { digits, e164 } = normalizeToE164(lead.phone);
  const customerName = lead.name && lead.name.trim() ? lead.name.trim() : 'Friend';
  const siteUrl = websiteLink || 'https://bovato.in';

  const messageText = `Hi ${customerName} 👋
Thanks for your interest in our offer!

Your exclusive offer is now available:
🎁 Use Coupon Code: *${couponCode}* to get *10% OFF + Free Express Shipping*.

Visit our store to claim your deal:
${siteUrl}

Reply to this message if you need any help with your grooming routine! 🌿`;

  const dispatchResult = await dispatchMetaMessage({
    toDigits: digits,
    bodyText: messageText,
  });

  const waStatus = dispatchResult.success ? 'sent' : 'failed';
  const directWaUrl = `https://wa.me/${digits}?text=${encodeURIComponent(messageText)}`;

  const messageDoc = await WhatsAppMessage.create({
    leadId: lead._id,
    phone: e164,
    templateName: 'exclusive_offer_welcome',
    messageType: 'offer',
    status: waStatus,
    providerMessageId: dispatchResult.providerMessageId || '',
    messageBody: messageText,
    sentAt: dispatchResult.success ? new Date() : undefined,
    failedAt: dispatchResult.success ? undefined : new Date(),
    errorMessage: dispatchResult.error || '',
    rawResponse: dispatchResult.rawResponse,
  });

  lead.whatsappStatus = waStatus;
  await lead.save();

  return {
    success: dispatchResult.success,
    messageId: messageDoc._id,
    providerMessageId: dispatchResult.providerMessageId,
    whatsappUrl: directWaUrl,
    messageText,
    dispatchedVia: dispatchResult.dispatchedVia,
  };
}

/**
 * 5. Send Custom or Template WhatsApp Message from Admin Dashboard
 */
async function sendCustomWhatsAppMessage({ lead, messageText, templateName = 'admin_custom' }) {
  if (!lead || !lead.phone) return { success: false, error: 'Invalid lead' };

  if (lead.consentGiven === false) {
    return { success: false, error: 'Cannot send: user has not given WhatsApp consent' };
  }

  const { digits, e164 } = normalizeToE164(lead.phone);
  const dispatchResult = await dispatchMetaMessage({
    toDigits: digits,
    bodyText: messageText,
  });

  const waStatus = dispatchResult.success ? 'sent' : 'failed';
  const directWaUrl = `https://wa.me/${digits}?text=${encodeURIComponent(messageText)}`;

  const messageDoc = await WhatsAppMessage.create({
    leadId: lead._id,
    phone: e164,
    templateName,
    messageType: 'custom',
    status: waStatus,
    providerMessageId: dispatchResult.providerMessageId || '',
    messageBody: messageText,
    sentAt: dispatchResult.success ? new Date() : undefined,
    failedAt: dispatchResult.success ? undefined : new Date(),
    errorMessage: dispatchResult.error || '',
    rawResponse: dispatchResult.rawResponse,
  });

  lead.whatsappStatus = waStatus;
  lead.lastContactedAt = new Date();
  await lead.save();

  return {
    success: dispatchResult.success,
    messageId: messageDoc._id,
    providerMessageId: dispatchResult.providerMessageId,
    whatsappUrl: directWaUrl,
    dispatchedVia: dispatchResult.dispatchedVia,
  };
}

/**
 * 6. Send Cart Recovery Stage Message
 */
async function sendCartRecoveryMessage({
  cart,
  stage = 1,
  recoveryUrl,
  couponCode = '',
  discountPercent = 10,
}) {
  if (!cart || (!cart.phone && !cart.normalizedPhone)) {
    return { success: false, error: 'Invalid cart or missing phone' };
  }

  if (cart.consentGiven === false || cart.optedOut === true) {
    return { success: false, error: 'Customer has opted out or consent was not provided' };
  }

  const rawPhone = cart.normalizedPhone || cart.phone;
  const { digits, e164 } = normalizeToE164(rawPhone);
  const name = cart.customerName && cart.customerName.trim() ? cart.customerName.trim() : 'there';
  const finalRecoveryUrl = recoveryUrl || `http://localhost:8080/recover-cart/${cart.recoveryToken}`;

  let messageText = '';
  if (stage === 1) {
    messageText = couponCode
      ? `Hi ${name} 👋\nYou left some items in your cart.\nYour cart is still waiting for you.\n\n🎁 Complete your order and get ${discountPercent}% OFF with code *${couponCode}*:\n${finalRecoveryUrl}`
      : `Hi ${name} 👋\nYou left some items in your cart.\nYour cart is still waiting for you.\n\nComplete your order:\n${finalRecoveryUrl}`;
  } else if (stage === 2) {
    messageText = couponCode
      ? `Hi ${name}, your cart is still waiting for you 🛒\nTake another look at your selected products. Use code *${couponCode}* for ${discountPercent}% OFF:\n${finalRecoveryUrl}`
      : `Hi ${name}, your cart is still waiting for you 🛒\nTake another look at your selected products:\n${finalRecoveryUrl}`;
  } else {
    messageText = couponCode
      ? `Your cart is about to expire.\nClaim your ${discountPercent}% OFF with code *${couponCode}* before it's gone:\n${finalRecoveryUrl}`
      : `Your cart is about to expire.\nComplete your order here:\n${finalRecoveryUrl}`;
  }

  const dispatchResult = await dispatchMetaMessage({
    toDigits: digits,
    bodyText: messageText,
  });

  const waStatus = dispatchResult.success ? 'sent' : 'failed';
  const directWaUrl = `https://wa.me/${digits}?text=${encodeURIComponent(messageText)}`;

  const messageDoc = await WhatsAppMessage.create({
    cartId: cart._id,
    phone: e164,
    templateName: `cart_recovery_stage_${stage}`,
    messageType: `cart_recovery_stage_${stage}`,
    recoveryStage: stage,
    campaignId: cart.utmCampaign || 'cart_recovery',
    status: waStatus,
    providerMessageId: dispatchResult.providerMessageId || '',
    messageBody: messageText,
    sentAt: dispatchResult.success ? new Date() : undefined,
    failedAt: dispatchResult.success ? undefined : new Date(),
    errorMessage: dispatchResult.error || '',
    rawResponse: dispatchResult.rawResponse,
  });

  cart.recoveryStage = stage;
  cart.recoveryStatus = waStatus === 'sent' ? 'message_sent' : 'failed';
  cart.remindersCount = (cart.remindersCount || 0) + 1;
  cart.lastReminderAt = new Date();

  cart.activityHistory.push({
    event: `whatsapp_stage_${stage}_sent`,
    timestamp: new Date(),
    details: `Dispatched Stage ${stage} WhatsApp recovery message (Status: ${waStatus})`,
  });

  await cart.save();

  return {
    success: dispatchResult.success,
    messageId: messageDoc._id,
    providerMessageId: dispatchResult.providerMessageId,
    whatsappUrl: directWaUrl,
    messageText,
    dispatchedVia: dispatchResult.dispatchedVia,
  };
}

/**
 * 7. Send Manual Cart WhatsApp Message from Admin
 */
async function sendManualCartWhatsApp({ cart, messageText, templateName = 'admin_cart_recovery' }) {
  if (!cart || (!cart.phone && !cart.normalizedPhone)) {
    return { success: false, error: 'Invalid cart or missing phone' };
  }

  const rawPhone = cart.normalizedPhone || cart.phone;
  const { digits, e164 } = normalizeToE164(rawPhone);

  const dispatchResult = await dispatchMetaMessage({
    toDigits: digits,
    bodyText: messageText,
  });

  const waStatus = dispatchResult.success ? 'sent' : 'failed';
  const directWaUrl = `https://wa.me/${digits}?text=${encodeURIComponent(messageText)}`;

  const messageDoc = await WhatsAppMessage.create({
    cartId: cart._id,
    phone: e164,
    templateName,
    messageType: 'cart_recovery_manual',
    recoveryStage: cart.recoveryStage || 1,
    status: waStatus,
    providerMessageId: dispatchResult.providerMessageId || '',
    messageBody: messageText,
    sentAt: dispatchResult.success ? new Date() : undefined,
    failedAt: dispatchResult.success ? undefined : new Date(),
    errorMessage: dispatchResult.error || '',
    rawResponse: dispatchResult.rawResponse,
  });

  cart.recoveryStatus = waStatus === 'sent' ? 'message_sent' : 'failed';
  cart.remindersCount = (cart.remindersCount || 0) + 1;
  cart.lastReminderAt = new Date();
  cart.activityHistory.push({
    event: 'whatsapp_custom_sent',
    timestamp: new Date(),
    details: `Admin sent manual WhatsApp message: "${messageText.substring(0, 60)}..."`,
  });
  await cart.save();

  return {
    success: dispatchResult.success,
    messageId: messageDoc._id,
    providerMessageId: dispatchResult.providerMessageId,
    whatsappUrl: directWaUrl,
    dispatchedVia: dispatchResult.dispatchedVia,
  };
}

/**
 * 8. Send Phone Verification Confirmation WhatsApp Message
 */
async function sendVerificationConfirmation({
  lead,
  couponCode = 'BOVATO10',
  websiteLink = 'http://localhost:8080',
}) {
  if (!lead || !lead.phone) return { success: false, error: 'Invalid lead' };

  const { digits, e164 } = normalizeToE164(lead.phone);
  const customerName = lead.name && lead.name.trim() ? lead.name.trim() : 'Friend';
  const siteUrl = websiteLink || 'https://bovato.in';

  const messageText = `🎉 *BOVATO — Mobile Number Verified!*

Hi ${customerName} 👋,
Your WhatsApp number has been successfully verified!

🎁 Here is your exclusive VIP welcome discount:
Use Coupon Code: *${couponCode}* at checkout to get *10% OFF + Free Express Shipping*.

Claim your discount now:
${siteUrl}

Thank you for choosing BOVATO! 🌿`;

  const dispatchResult = await dispatchMetaMessage({
    toDigits: digits,
    bodyText: messageText,
  });

  const waStatus = dispatchResult.success ? 'sent' : 'failed';
  const directWaUrl = `https://wa.me/${digits}?text=${encodeURIComponent(messageText)}`;

  try {
    await WhatsAppMessage.create({
      leadId: lead._id,
      phone: e164,
      templateName: 'verification_confirmation',
      messageType: 'custom',
      status: waStatus,
      providerMessageId: dispatchResult.providerMessageId || '',
      messageBody: messageText,
      sentAt: dispatchResult.success ? new Date() : undefined,
      failedAt: dispatchResult.success ? undefined : new Date(),
      errorMessage: dispatchResult.error || '',
      rawResponse: dispatchResult.rawResponse,
    });
  } catch (err) {
    console.warn('[WHATSAPP] Failed to record verification confirmation in DB:', err.message);
  }

  return {
    success: dispatchResult.success,
    providerMessageId: dispatchResult.providerMessageId,
    whatsappUrl: directWaUrl,
    messageText,
    dispatchedVia: dispatchResult.dispatchedVia,
  };
}

function formatWhatsAppNumber(rawPhone) {
  return normalizeToE164(rawPhone).digits;
}

module.exports = {
  normalizeToE164,
  formatWhatsAppNumber,
  getWhatsAppConfig,
  dispatchMetaMessage,
  sendMetaTemplateMessage,
  updateOrderNotificationStatus,
  sendOrderNotification,
  sendOrderConfirmationWhatsApp,
  sendOrderShippedWhatsApp,
  sendOrderOutForDeliveryWhatsApp,
  sendOrderDeliveredWhatsApp,
  sendOrderCancelledWhatsApp,
  sendTestMessage,
  sendWhatsAppOTP,
  sendLeadWelcomeOffer,
  sendVerificationConfirmation,
  sendCustomWhatsAppMessage,
  sendCartRecoveryMessage,
  sendManualCartWhatsApp,
};
