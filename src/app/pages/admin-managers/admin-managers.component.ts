
import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';

@Component({
  selector: 'app-admin-managers',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './admin-managers.component.html',
  styleUrl: './admin-managers.component.css'
})
export class AdminManagersComponent {
  private http = inject(HttpClient);

  manager = {
    fullName: '',
    email: '',
    password: '',
    storeId: ''
  };

  stores = [
    { id: 1, name: 'TechStore — Lyon' },
    { id: 2, name: 'Maison Plus — Nice' },
    { id: 3, name: 'Mode Avenue — Toulouse' },
    { id: 4, name: 'ElectroCity — Lyon' },
    { id: 5, name: 'Univers Maison — Lille' },
    { id: 6, name: 'Côté Déco — Paris' },
    { id: 7, name: 'SportZone — Lyon' },
    { id: 8, name: 'Le Marché — Toulouse' },
    { id: 9, name: 'SuperPrix — Bordeaux' },
    { id: 10, name: 'Mobilia — Bordeaux' }
  ];

  loading = false;
  successMessage = '';
  errorMessage = '';

  createManager(): void {
    this.successMessage = '';
    this.errorMessage = '';

    if (
      !this.manager.fullName.trim() ||
      !this.manager.email.trim() ||
      !this.manager.password ||
      !this.manager.storeId
    ) {
      this.errorMessage = 'Veuillez remplir tous les champs.';
      return;
    }

    if (this.manager.password.length < 12) {
      this.errorMessage =
        'Le mot de passe doit contenir au moins 12 caractères.';
      return;
    }

    this.loading = true;

    this.http.post(
      'http://localhost:3000/api/admin/managers',
      {
        fullName: this.manager.fullName.trim(),
        email: this.manager.email.trim(),
        password: this.manager.password,
        storeId: Number(this.manager.storeId)
      },
      { withCredentials: true }
    ).subscribe({
      next: () => {
        this.successMessage = 'Manager créé avec succès !';
        this.manager = {
          fullName: '',
          email: '',
          password: '',
          storeId: ''
        };
        this.loading = false;
      },
      error: (error) => {
        this.errorMessage =
          error.error?.error ||
          error.error?.message ||
          'Impossible de créer le manager. Vérifiez votre connexion.';
        this.loading = false;
      }
    });
  }
}
