
import { CommonModule } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';

interface ActivityLog {
  id: number;
  userId: number | null;
  email: string | null;
  role: string | null;
  action: string;
  details: string | null;
  ipAddress: string | null;
  createdAt: string;
}

interface ActivityLogsResponse {
  logs: ActivityLog[];
  total: number;
  limit: number;
  offset: number;
}

@Component({
  selector: 'app-admin-activity-logs',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './admin-activity-logs.component.html',
  styleUrl: './admin-activity-logs.component.css'
})
export class AdminActivityLogsComponent implements OnInit {
  private readonly http = inject(HttpClient);

  private readonly apiUrl =
    'http://localhost:3000/api/admin/activity-logs';

  logs: ActivityLog[] = [];
  total = 0;
  searchTerm = '';
  loading = true;
  errorMessage = '';

  ngOnInit(): void {
    this.loadLogs();
  }

  loadLogs(): void {
    this.loading = true;
    this.errorMessage = '';

    this.http.get<ActivityLogsResponse>(
      `${this.apiUrl}?limit=200&offset=0`,
      { withCredentials: true }
    ).subscribe({
      next: (response) => {
        this.logs = response.logs ?? [];
        this.total = response.total ?? 0;
        this.loading = false;
      },
      error: (error: HttpErrorResponse) => {
        console.error('Could not load activity logs:', error);

        if (error.status === 401) {
          this.errorMessage =
            'Votre session a expiré. Veuillez vous reconnecter.';
        } else if (error.status === 403) {
          this.errorMessage =
            'Accès réservé à l’administrateur.';
        } else if (error.status === 0) {
          this.errorMessage =
            'Impossible de contacter le serveur. Vérifiez que le backend fonctionne et que CORS autorise cette application.';
        } else {
          this.errorMessage =
            'Impossible de charger l’historique des activités. Vérifiez le serveur et réessayez.';
        }

        this.loading = false;
      }
    });
  }

  get filteredLogs(): ActivityLog[] {
    const term = this.searchTerm.trim().toLowerCase();

    if (!term) {
      return this.logs;
    }

    return this.logs.filter(log =>
      [
        log.email,
        log.role,
        log.action,
        log.details,
        log.ipAddress
      ].some(value =>
        (value ?? '').toLowerCase().includes(term)
      )
    );
  }

  getActionLabel(action: string): string {
    const labels: Record<string, string> = {
      LOGIN_SUCCESS: 'Connexion réussie',
      LOGIN_FAILED: 'Échec de connexion',
      LOGOUT: 'Déconnexion',
      REGISTER: 'Inscription'
    };

    return labels[action] ?? action;
  }

  trackById(index: number, log: ActivityLog): number {
    return log.id;
  }
}
