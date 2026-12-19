
import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import {
  DomSanitizer,
  SafeResourceUrl
} from '@angular/platform-browser';
import { HttpClient } from '@angular/common/http';

interface CurrentUser {
  id: number;
  fullName: string;
  email: string;
  role: 'admin' | 'director' | 'manager' | 'user';
  storeId: number | null;
}

interface CurrentUserResponse {
  user: CurrentUser;
}

@Component({
  selector: 'app-magasins',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './magasins.component.html',
  styleUrl: './magasins.component.css'
})
export class MagasinsComponent implements OnInit {
  reportUrl: SafeResourceUrl | null = null;
  errorMessage = '';

  private readonly baseEmbedUrl =
    'https://app.powerbi.com/reportEmbed' +
    '?reportId=2b02b9eb-c6d8-4a2a-936b-4cf92f4fe930' +
    '&autoAuth=true' +
    '&ctid=604f1a96-cbe8-43f8-abbf-f8eaf5d85730' +
    '&navContentPaneEnabled=false' +
    '&filterPaneEnabled=false';

  constructor(
    private http: HttpClient,
    private sanitizer: DomSanitizer
  ) {}

  ngOnInit(): void {
    this.http.get<CurrentUserResponse>(
      'http://localhost:3000/api/auth/me',
      { withCredentials: true }
    ).subscribe({
      next: (response) => {
        const user = response.user;

        console.log('Connected user role:', user.role);

        const params = new URLSearchParams();

        if (user.role === 'director') {
          // Director: Analyse des magasins.
          params.set(
            'pageName',
            'fb2f513db1a9914709b7'
          );

        } else if (user.role === 'manager') {
          // Manager: Details Magasin for their assigned store.
          if (user.storeId == null) {
            this.errorMessage =
              'Aucun magasin n’est associé à ce compte manager.';
            return;
          }

          params.set(
            'pageName',
            'e27c3c03acc8f2bf026e'
          );

          params.set(
            'filter',
            `dw_pfe_x0020_dim_magasin/id eq ${user.storeId}`
          );

        } else {
          // Admin and regular users cannot access this page.
          this.errorMessage =
            'Vous n’avez pas l’autorisation d’accéder à cette page.';
          return;
        }

        const embedUrl =
          this.baseEmbedUrl + '&' + params.toString();

        this.reportUrl =
          this.sanitizer.bypassSecurityTrustResourceUrl(
            embedUrl
          );
      },

      error: (error) => {
        console.error(
          'Could not load current user:',
          error
        );

        this.errorMessage =
          'Impossible de récupérer votre compte. Veuillez vous reconnecter.';
      }
    });
  }
}
