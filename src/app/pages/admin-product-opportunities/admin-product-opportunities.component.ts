
import { CommonModule } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';

interface ProductCandidate {
  candidate_id: number;
  product_name: string;
  image_url?: string | null;
  brand: string | null;
  category: string | null;
  description: string | null;
  estimated_price: number | null;
  currency: string;
  estimated_price_tnd?: number | null;
  tnd_rate?: number | null;
  tnd_rate_source?: string | null;
  tnd_rate_updated?: string | null;
  source_url: string | null;
  market_evidence: string | null;
  opportunity_score: number;
  status: 'Pending' | 'Approved' | 'Rejected' | 'Review';
  created_at: string;
}

@Component({
  selector: 'app-admin-product-opportunities',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './admin-product-opportunities.component.html',
  styleUrl: './admin-product-opportunities.component.css'
})
export class AdminProductOpportunitiesComponent implements OnInit {
  private readonly http = inject(HttpClient);

  private readonly apiUrl =
    'http://localhost:3000/api/admin/product-candidates';

  candidates: ProductCandidate[] = [];

  loading = false;
  saving = false;
  updatingCandidateId: number | null = null;
  showForm = false;
  errorMessage = '';
  successMessage = '';
  searchTerm = '';
  statusFilter = 'All';

  form = {
    product_name: '',
    brand: '',
    category: '',
    description: '',
    estimated_price: null as number | null,
    currency: 'EUR',
    source_url: '',
    market_evidence: ''
  };

  ngOnInit(): void {
    this.loadCandidates();
  }

  loadCandidates(): void {
    this.loading = true;
    this.errorMessage = '';

    this.http.get<{ candidates: ProductCandidate[] }>(
      this.apiUrl,
      { withCredentials: true }
    ).subscribe({
      next: response => {
        this.candidates = response.candidates ?? [];
        this.loading = false;
      },
      error: (error: HttpErrorResponse) => {
        this.loading = false;
        this.handleError(error, 'Impossible de charger les opportunités.');
      }
    });
  }

  get filteredCandidates(): ProductCandidate[] {
    const term = this.searchTerm.trim().toLowerCase();

    return this.candidates.filter(candidate => {
      const matchesSearch = !term || [
        candidate.product_name,
        candidate.brand,
        candidate.category
      ].some(value => (value ?? '').toLowerCase().includes(term));

      const matchesStatus =
        this.statusFilter === 'All' ||
        candidate.status === this.statusFilter;

      return matchesSearch && matchesStatus;
    });
  }

  get pendingCount(): number {
    return this.candidates.filter(c => c.status === 'Pending').length;
  }

  get reviewCount(): number {
    return this.candidates.filter(c => c.status === 'Review').length;
  }

  get approvedCount(): number {
    return this.candidates.filter(c => c.status === 'Approved').length;
  }

  openForm(): void {
    this.errorMessage = '';
    this.successMessage = '';
    this.showForm = true;
  }

  cancelForm(): void {
    this.showForm = false;
    this.resetForm();
  }

  submitCandidate(): void {
    this.errorMessage = '';
    this.successMessage = '';

    const productName = this.form.product_name.trim();

    if (!productName) {
      this.errorMessage = 'Le nom du produit est obligatoire.';
      return;
    }

    if (
      this.form.estimated_price !== null &&
      (!Number.isFinite(this.form.estimated_price) ||
        this.form.estimated_price < 0)
    ) {
      this.errorMessage = 'Veuillez saisir un prix valide.';
      return;
    }

    const payload = {
      ...this.form,
      product_name: productName,
      brand: this.form.brand.trim() || null,
      category: this.form.category.trim() || null,
      description: this.form.description.trim() || null,
      source_url: this.form.source_url.trim() || null,
      market_evidence: this.form.market_evidence.trim() || null
    };

    this.saving = true;

    this.http.post<{ success: boolean; message: string }>(
      this.apiUrl,
      payload,
      { withCredentials: true }
    ).subscribe({
      next: response => {
        this.saving = false;
        this.showForm = false;
        this.resetForm();
        this.successMessage =
          response.message || 'Opportunité enregistrée avec succès.';
        this.loadCandidates();
      },
      error: (error: HttpErrorResponse) => {
        this.saving = false;

        if (error.status === 409) {
          this.errorMessage =
            error.error?.error ||
            'Ce produit existe déjà ou cette opportunité est déjà enregistrée.';
          return;
        }

        this.handleError(error, 'Impossible d’enregistrer le produit.');
      }
    });
  }

updateCandidateStatus(
  candidate: ProductCandidate,
  status: 'Approved' | 'Review'
): void {
  if (this.updatingCandidateId !== null) {
    return;
  }

  const action = status === 'Approved'
    ? 'approuver'
    : 'envoyer à l’approfondissement';

  if (!window.confirm(
    `Voulez-vous ${action} le produit "${candidate.product_name}" ?`
  )) {
    return;
  }

  this.errorMessage = '';
  this.successMessage = '';
  this.updatingCandidateId = candidate.candidate_id;

  this.http.patch<{ success: boolean; message: string }>(
    this.apiUrl,
    {
      candidate_id: candidate.candidate_id,
      status
    },
    { withCredentials: true }
  ).subscribe({
    next: response => {
      candidate.status = status;
      this.updatingCandidateId = null;
      this.successMessage = response.message;
    },
    error: (error: HttpErrorResponse) => {
      this.updatingCandidateId = null;
      this.handleError(
        error,
        'Impossible de mettre à jour le statut du produit.'
      );
    }
  });
}

  private resetForm(): void {
    this.form = {
      product_name: '',
      brand: '',
      category: '',
      description: '',
      estimated_price: null,
      currency: 'EUR',
      source_url: '',
      market_evidence: ''
    };
  }

  private handleError(error: HttpErrorResponse, fallback: string): void {
    if (error.status === 401) {
      this.errorMessage = 'Votre session a expiré. Veuillez vous reconnecter.';
    } else if (error.status === 403) {
      this.errorMessage = 'Cette fonctionnalité est réservée aux administrateurs.';
    } else {
      this.errorMessage =
        error.error?.error ||
        error.error?.message ||
        fallback;
    }
  }
}
