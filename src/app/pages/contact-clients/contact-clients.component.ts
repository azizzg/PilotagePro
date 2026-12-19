
import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  ClientsService,
  Client
} from '../../services/clients.service';

@Component({
  selector: 'app-contact-clients',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './contact-clients.component.html',
  styleUrl: './contact-clients.component.css'
})
export class ContactClientsComponent implements OnInit {
  private clientsService = inject(ClientsService);

  clients: Client[] = [];
  search = '';
  selectedClient: Client | null = null;

  subject = '';
  message = '';

  loading = false;
  sending = false;
  error = '';
  success = '';

  ngOnInit(): void {
    this.loadClients();
  }

  loadClients(): void {
    this.loading = true;
    this.error = '';

    this.clientsService.getClients().subscribe({
      next: (response) => {
        this.clients = response.clients;
        this.loading = false;
      },
      error: (err) => {
        console.error('Erreur de chargement des clients', err);
        this.error = 'Impossible de charger les clients. Vérifiez que Flask est démarré.';
        this.loading = false;
      }
    });
  }

  get filteredClients(): Client[] {
    const query = this.search.trim().toLowerCase();

    return this.clients.filter(client => {
      const name = client.Nom_Client || '';
      const email = client.Email || '';
      const city = client.Ville || '';

      return (
        name.toLowerCase().includes(query) ||
        email.toLowerCase().includes(query) ||
        city.toLowerCase().includes(query)
      );
    });
  }

  selectClient(client: Client): void {
    if (!client.Email?.trim()) {
      this.error = 'Ce client ne possède pas d’adresse email.';
      return;
    }

    this.selectedClient = client;
    this.error = '';
    this.success = '';
  }

  sendEmail(): void {
    this.error = '';
    this.success = '';

    if (!this.selectedClient?.Email?.trim()) {
      this.error = 'Sélectionnez un client avec une adresse email.';
      return;
    }

    if (!this.subject.trim() || !this.message.trim()) {
      this.error = 'Veuillez remplir l’objet et le message.';
      return;
    }

    this.sending = true;

    this.clientsService.sendEmail({
      email: this.selectedClient.Email.trim(),
      subject: this.subject.trim(),
      message: this.message.trim()
    }).subscribe({
      next: (response) => {
        this.success = response.message || 'Email envoyé avec succès.';
        this.sending = false;
        this.subject = '';
        this.message = '';
      },
      error: (err) => {
        console.error('Erreur d’envoi', err);
        this.error =
          err.error?.message ||
          'Échec de l’envoi. Vérifiez le backend Flask et la configuration email.';
        this.sending = false;
      }
    });
  }
}
