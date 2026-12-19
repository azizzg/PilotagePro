
import { CommonModule } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../../auth/auth.service';
import {
  ChatMessage,
  MessageConversation,
  MessagingContact,
  MessagingService
} from '../../services/messaging.service';

@Component({
  selector: 'app-messagerie',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './messagerie.component.html',
  styleUrl: './messagerie.component.css'
})
export class MessagerieComponent implements OnInit {
  private messaging = inject(MessagingService);
  auth = inject(AuthService);

  conversations: MessageConversation[] = [];
  contacts: MessagingContact[] = [];
  messages: ChatMessage[] = [];

  selectedConversation: MessageConversation | null = null;
  selectedContactId: number | null = null;
  draft = '';

  loadingConversations = false;
  loadingMessages = false;
  sending = false;
  creatingConversation = false;

  errorMessage = '';
  successMessage = '';

  ngOnInit(): void {
    this.loadConversations();
    this.loadContacts();
  }

  get currentUserId(): number | null {
    return this.auth.currentUser?.id ?? null;
  }

  loadConversations(): void {
    this.loadingConversations = true;

    this.messaging.getConversations().subscribe({
      next: response => {
        this.conversations = response.conversations;
        this.loadingConversations = false;

        if (this.selectedConversation) {
          const updated = this.conversations.find(
            c => c.conversation_id ===
              this.selectedConversation?.conversation_id
          );

          if (updated) {
            this.selectedConversation = updated;
          }
        }
      },
      error: error => {
        this.loadingConversations = false;
        this.errorMessage =
          error.error?.message ||
          'Impossible de charger les conversations.';
      }
    });
  }

  loadContacts(): void {
    this.messaging.getContacts().subscribe({
      next: response => {
        this.contacts = response.contacts;
      },
      error: error => {
        this.errorMessage =
          error.error?.message ||
          'Impossible de charger les contacts.';
      }
    });
  }

  openConversation(conversation: MessageConversation): void {
    this.selectedConversation = conversation;
    this.messages = [];
    this.draft = '';
    this.errorMessage = '';
    this.successMessage = '';
    this.loadMessages(conversation.conversation_id);
  }

  loadMessages(conversationId: number): void {
    this.loadingMessages = true;

    this.messaging.getMessages(conversationId).subscribe({
      next: response => {
        if (
          this.selectedConversation?.conversation_id === conversationId
        ) {
          this.messages = response.messages;
        }

        this.loadingMessages = false;
        this.loadConversations();
      },
      error: error => {
        this.loadingMessages = false;
        this.errorMessage =
          error.error?.message ||
          'Impossible de charger les messages.';
      }
    });
  }

  startConversation(): void {
    if (
      this.selectedContactId === null ||
      this.creatingConversation
    ) {
      return;
    }

    this.creatingConversation = true;
    this.errorMessage = '';
    this.successMessage = '';

    this.messaging.createConversation(this.selectedContactId).subscribe({
      next: response => {
        this.creatingConversation = false;
        this.selectedContactId = null;

        this.loadContacts();

        this.messaging.getConversations().subscribe({
          next: listResponse => {
            this.conversations = listResponse.conversations;

            const conversation = this.conversations.find(
              c => c.conversation_id === response.conversationId
            );

            if (conversation) {
              this.openConversation(conversation);
            } else {
              this.errorMessage =
                'Conversation créée, mais impossible de l’afficher.';
            }
          },
          error: () => {
            this.errorMessage =
              'Conversation créée, mais impossible de charger la liste.';
          }
        });
      },
      error: error => {
        this.creatingConversation = false;
        this.errorMessage =
          error.error?.message ||
          'Impossible de créer la conversation.';
      }
    });
  }

  sendMessage(): void {
    const body = this.draft.trim();
    const conversation = this.selectedConversation;

    if (
      !body ||
      body.length > 2000 ||
      !conversation ||
      this.sending
    ) {
      return;
    }

    this.sending = true;
    this.errorMessage = '';

    this.messaging.sendMessage(
      conversation.conversation_id,
      body
    ).subscribe({
      next: () => {
        this.draft = '';
        this.sending = false;
        this.loadMessages(conversation.conversation_id);
      },
      error: error => {
        this.sending = false;
        this.errorMessage =
          error.error?.message ||
          'Impossible d’envoyer le message.';
      }
    });
  }


  isOwnMessage(message: ChatMessage): boolean {
    return message.sender_id === this.currentUserId;
  }

  trackConversation(
    _index: number,
    conversation: MessageConversation
  ): number {
    return conversation.conversation_id;
  }

  trackMessage(_index: number, message: ChatMessage): number {
    return message.id;
  }
}
