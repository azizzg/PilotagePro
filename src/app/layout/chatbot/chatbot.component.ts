
import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';

interface ChatMessage {
  role: 'user' | 'bot';
  text: string;
}

interface ChatbotResponse {
  answer?: string;
  intent?: string;
  source?: string;
  error?: string;
}

@Component({
  selector: 'app-chatbot',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './chatbot.component.html',
  styleUrl: './chatbot.component.css'
})
export class ChatbotComponent {
  isOpen = false;
  isLoading = false;
  message = '';

  private readonly apiUrl = 'http://localhost:3000/api/chatbot-ai';

  messages: ChatMessage[] = [
    {
      role: 'bot',
      text: 'Bonjour ! 👋 Je suis votre assistant IA Bee Coders. Posez-moi vos questions sur les ventes, les produits, les clients ou les magasins.'
    }
  ];

  async sendMessage(): Promise<void> {
    const question = this.message.trim();

    if (!question || this.isLoading) {
      return;
    }

    this.messages.push({
      role: 'user',
      text: question
    });

    this.message = '';
    this.isLoading = true;

    try {
      
const response = await fetch(this.apiUrl, {
  method: 'POST',
  credentials: 'include',
  headers: {
    'Content-Type': 'application/json'
  },
  body: JSON.stringify({
    message: question
  })
});


      
const data: ChatbotResponse = await response.json();

if (!response.ok) {
  const errorMessage =
    data.answer ||
    data.error ||
    (response.status === 403
      ? "Désolé, vous n'êtes pas autorisé à consulter ces données."
      : `Une erreur est survenue (${response.status}).`);

  this.messages.push({
    role: 'bot',
    text: errorMessage
  });

  return;
}

this.messages.push({
  role: 'bot',
  text: data.answer || 'Je n’ai pas reçu de réponse.'
});

console.log('Chatbot intent:', data.intent);
console.log('Chatbot source:', data.source);


      console.log('Chatbot intent:', data.intent);
      console.log('Chatbot source:', data.source);

    } catch (error) {
      console.error('Chatbot error:', error);

      let errorMessage =
        'Impossible de contacter le chatbot. Vérifiez que Flask fonctionne sur le port 5000.';

      if (error instanceof TypeError) {
        errorMessage =
          'Le serveur Flask est inaccessible. Vérifiez qu’il est démarré et que la connexion est autorisée.';
      } else if (error instanceof Error && error.message) {
        errorMessage = error.message;
      }

      this.messages.push({
        role: 'bot',
        text: errorMessage
      });

    } finally {
      this.isLoading = false;
    }
  }

  toggleChat(): void {
    this.isOpen = !this.isOpen;
  }

  clearChat(): void {
    if (this.isLoading) {
      return;
    }

    this.messages = [
      {
        role: 'bot',
        text: 'Bonjour ! 👋 Je suis votre assistant IA Bee Coders. Posez-moi vos questions sur vos ventes, produits, clients ou magasins.'
      }
    ];
  }
}
