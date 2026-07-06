// lib/notifications.ts
// Complete push notification system

import { Expo, ExpoPushMessage } from 'expo-server-sdk';
import { getDb, getRows } from './db';

let expo: Expo | null = null;

function getExpo(): Expo {
  if (!expo) {
    if (!process.env.EXPO_ACCESS_TOKEN) {
      console.warn('EXPO_ACCESS_TOKEN not configured');
      expo = new Expo();
    } else {
      expo = new Expo({ accessToken: process.env.EXPO_ACCESS_TOKEN });
    }
  }
  return expo;
}

export interface NotificationResult {
  success: boolean;
  sent?: number;
  failed?: number;
  error?: string;
}

// ============================================
// SEND PUSH NOTIFICATION
// ============================================

export async function sendPushNotification(
  storeId: string,
  title: string,
  body: string,
  data?: Record<string, any>,
  targetUserIds?: string[]
): Promise<NotificationResult> {
  try {
    const sql = getDb();
    const expoClient = getExpo();

    // Build query
    let query = sql`
      SELECT token, user_id, user_type 
      FROM push_tokens 
      WHERE store_id = ${storeId}
    `;

    if (targetUserIds && targetUserIds.length > 0) {
      query = sql`
        SELECT token, user_id, user_type 
        FROM push_tokens 
        WHERE store_id = ${storeId}
          AND user_id = ANY(${targetUserIds})
      `;
    }

    const result = await query;
    
    // ✅ FIXED: Use getRows() instead of toArray()
    const tokens = getRows<{ token: string; user_id: string; user_type: string }>(result);

    if (tokens.length === 0) {
      return { success: true, sent: 0 };
    }

    const messages: ExpoPushMessage[] = [];
    const validTokens: typeof tokens = [];

    for (const token of tokens) {
      if (Expo.isExpoPushToken(token.token)) {
        validTokens.push(token);
        messages.push({
          to: token.token,
          sound: 'default',
          title: title.slice(0, 50),
          body: body.slice(0, 200),
          data: data || {},
          priority: 'high',
        });
      }
    }

    if (messages.length === 0) {
      return { success: true, sent: 0, failed: tokens.length };
    }

    const chunks = expoClient.chunkPushNotifications(messages);
    const tickets = [];

    for (const chunk of chunks) {
      try {
        const ticketChunk = await expoClient.sendPushNotificationsAsync(chunk);
        tickets.push(...ticketChunk);
      } catch (error) {
        console.error('Push notification chunk failed:', error);
      }
    }

    // Clean up invalid tokens
    let removed = 0;
    for (let i = 0; i < tickets.length; i++) {
      const ticket = tickets[i];
      if (ticket.status === 'error') {
        const isInvalid = ticket.message?.includes('DeviceNotRegistered') ||
                         ticket.message?.includes('invalid') ||
                         ticket.message?.includes('not registered');
        if (isInvalid && validTokens[i]) {
          try {
            await sql`
              DELETE FROM push_tokens 
              WHERE token = ${validTokens[i].token}
            `;
            removed++;
          } catch (deleteError) {
            console.error('Failed to delete invalid token:', deleteError);
          }
        }
      }
    }

    const sent = tickets.filter(t => t.status === 'ok').length;
    const failed = tickets.length - sent;

    return {
      success: true,
      sent,
      failed,
    };

  } catch (error) {
    console.error('Push notification error:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
    };
  }
}

// ============================================
// SEND ORDER NOTIFICATION
// ============================================

export async function sendOrderNotification(
  storeId: string,
  orderId: string,
  customerName: string,
  itemCount: number
): Promise<NotificationResult> {
  return await sendPushNotification(
    storeId,
    '📝 طلب جديد!',
    `${customerName} - ${itemCount} منتج`,
    {
      type: 'new_order',
      orderId: orderId,
      customerName: customerName,
      itemCount: itemCount,
      screen: 'orders',
    }
  );
}

// ============================================
// SEND ORDER STATUS NOTIFICATION
// ============================================

export async function sendOrderStatusNotification(
  storeId: string,
  orderId: string,
  status: string,
  customerName: string
): Promise<NotificationResult> {
  const statusLabels: Record<string, string> = {
    confirmed: 'تم تأكيد طلبك',
    preparing: 'طلبك قيد التحضير',
    ready: 'طلبك جاهز',
    delivered: 'تم توصيل طلبك',
    cancelled: 'تم إلغاء طلبك',
  };

  return await sendPushNotification(
    storeId,
    statusLabels[status] || 'تحديث الطلب',
    `${customerName} - ${statusLabels[status] || status}`,
    {
      type: 'order_status',
      orderId: orderId,
      status: status,
      screen: 'orders',
    }
  );
}

// ============================================
// SEND STOCK ALERT NOTIFICATION
// ============================================

export async function sendStockAlertNotification(
  storeId: string,
  productName: string,
  currentStock: number,
  minStock: number
): Promise<NotificationResult> {
  return await sendPushNotification(
    storeId,
    '⚠️ تنبيه المخزون المنخفض',
    `المنتج "${productName}" - المتبقي: ${currentStock} (الحد الأدنى: ${minStock})`,
    {
      type: 'stock_alert',
      productName: productName,
      currentStock: currentStock,
      minStock: minStock,
      screen: 'stock',
    }
  );
}