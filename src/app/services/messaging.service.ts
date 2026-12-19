
import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';

const API_URL = 'http://localhost:3000/api/messages';

// Context attached to a message from a dashboard.
export interface MessageContext {
  page: string;
  metric: string;
  period?: string;
  filters?: Record<string, string | number | boolean | null>;
  dashboardUrl?: string;
}

export interface MessageConversation {
  conversation_id: number;
  other_user_id: number;
  other_user_name: string;
  other_user_role: 'admin' | 'manager' | 'director';
  last_message_at: string | null;
  last_message: string | null;
  unread_count: number;
}

export interface ChatMessage {
  id: number;
  sender_id: number;
  sender_name: string;
  body: string;
  created_at: string;
  context?: MessageContext | null;
}

export interface MessagingContact {
  id: number;
  full_name: string;
  role: 'admin' | 'manager' | 'director';
}
export interface SalesFilterOptions {
  categories: string[];
  subcategories: {
    category: string;
    subcategory: string;
  }[];
  cities: string[];
}

export interface StoreManager {
  id: number;
  full_name: string;
  role: 'manager';
}

@Injectable({ providedIn: 'root' })
export class MessagingService {
  private http = inject(HttpClient);

  private options = { withCredentials: true };

  getConversations(): Observable<{
    conversations: MessageConversation[];
  }> {
    return this.http.get<{ conversations: MessageConversation[] }>(
      `${API_URL}/conversations`,
      this.options
    );
  }
getSalesFilterOptions(): Observable<SalesFilterOptions> {
  return this.http.get<SalesFilterOptions>(
    'http://localhost:3000/api/sales-filter-options',
    this.options
  );
}
  getContacts(): Observable<{ contacts: MessagingContact[] }> {
    return this.http.get<{ contacts: MessagingContact[] }>(
      `${API_URL}/contacts`,
      this.options
    );
  }

  createConversation(recipientId: number): Observable<{
    conversationId: number;
    created: boolean;
  }> {
    return this.http.post<{
      conversationId: number;
      created: boolean;
    }>(
      `${API_URL}/conversations`,
      { recipientId },
      this.options
    );
  }

  getMessages(conversationId: number): Observable<{
    messages: ChatMessage[];
  }> {
    return this.http.get<{ messages: ChatMessage[] }>(
      `${API_URL}/conversations/${conversationId}`,
      this.options
    );
  }

getStoreManager(storeName: string): Observable<{
  manager: StoreManager;
}> {
  return this.http.get<{ manager: StoreManager }>(
    `${API_URL}/store-manager`,
    {
      ...this.options,
      params: { storeName }
    }
  );
}

  sendMessage(
    conversationId: number,
    body: string,
    context?: MessageContext
  ): Observable<{
    message: string;
    messageId: number;
  }> {
    const payload: {
      body: string;
      context?: MessageContext;
    } = { body };

    if (context) {
      payload.context = context;
    }

    return this.http.post<{
      message: string;
      messageId: number;
    }>(
      `${API_URL}/conversations/${conversationId}/messages`,
      payload,
      this.options
    );
  }
}
