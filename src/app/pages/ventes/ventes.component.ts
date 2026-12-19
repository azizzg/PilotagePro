
import { CommonModule } from '@angular/common';
import { Component, OnDestroy } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { FormsModule } from '@angular/forms';
import {
  DomSanitizer,
  SafeResourceUrl
} from '@angular/platform-browser';
import { Subscription } from 'rxjs';

import { AuthService } from '../../auth/auth.service';
import {
  MessagingService,
  MessageContext,
  MessagingContact
} from '../../services/messaging.service';

@Component({
  selector: 'app-ventes',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './ventes.component.html',
  styleUrl: './ventes.component.css'
})
export class VentesComponent implements OnDestroy {
  reportUrl: SafeResourceUrl | null = null;

  // Contextual messaging
  canAskQuestion = false;
  showQuestionForm = false;
  contacts: MessagingContact[] = [];

  selectedRecipientId: number | null = null;
  selectedMetric = 'Chiffre d’affaires';
  selectedPeriod = '';
  question = '';

  isLoadingContacts = false;
  isSending = false;

  successMessage = '';
  errorMessage = '';
  selectedCategory = '';
  selectedSubcategory = '';
  selectedCity = '';

  categories: string[] = [];

  subcategoryOptions: {
  category: string;
  subcategory: string;
}[] = [];

cities: string[] = [];

isLoadingFilterOptions = false;
filterOptionsLoaded = false;
  readonly metrics = [
    'Chiffre d’affaires',
    'Quantité vendue',
    'Nombre de ventes',
    'Prix moyen des ventes',
    'Performance des magasins',
    'Performance des produits',
    'Évolution des ventes',
    'Autre indicateur'
  ];

  private userSubscription: Subscription;

  constructor(
    private sanitizer: DomSanitizer,
    private authService: AuthService,
    private route: ActivatedRoute,
    private messagingService: MessagingService
  ) {
    this.userSubscription = this.authService.user$.subscribe(user => {
      this.canAskQuestion =
        !!user && (user.role === 'admin' || user.role === 'manager');

      // Preserve the existing Power BI report configuration.
      if (!user) {
        this.reportUrl = null;
        return;
      }

      const params = new URLSearchParams({
        reportId: '2b02b9eb-c6d8-4a2a-936b-4cf92f4fe930',
        autoAuth: 'true',
        ctid: '604f1a96-cbe8-43f8-abbf-f8eaf5d85730',
        pageName: '60d0a2bad801594d0922',
        navContentPaneEnabled: 'false',
        filterPaneEnabled: 'false'
      });
     const filters: string[] = [];

const period = this.route.snapshot.queryParamMap.get('period');
const category = this.route.snapshot.queryParamMap.get('category');
const subcategory = this.route.snapshot.queryParamMap.get('subcategory');
const city = this.route.snapshot.queryParamMap.get('city');

const escapeFilterValue = (value: string): string =>
  value.replace(/'/g, "''");

if (period && /^\d{4}$/.test(period)) {
  filters.push(
    `dw_pfe_x0020_dim_date/annee eq ${Number(period)}`
  );
}

if (category) {
  filters.push(
    `dw_pfe_x0020_dim_produit/categorie eq '${escapeFilterValue(category)}'`
  );
}

if (subcategory) {
  filters.push(
    `dw_pfe_x0020_dim_produit/sous_categorie eq '${escapeFilterValue(subcategory)}'`
  );
}

if (city) {
  filters.push(
    `dw_pfe_x0020_dim_magasin/Ville eq '${escapeFilterValue(city)}'`
  );
}

// Preserve the manager's store restriction.
if (user.role === 'manager') {
  const storeId = Number(user.storeId);

if (
  user.storeId == null ||
  !Number.isInteger(storeId) ||
  storeId < 1 ||
  storeId > 10
) {
  this.reportUrl = null;
  return;
}

filters.push(
  `dw_pfe_x0020_dim_magasin/id eq ${storeId}`
);

  filters.push(
    `dw_pfe_x0020_dim_magasin/id eq ${Number(user.storeId)}`
  );
}

if (filters.length > 0) {
  params.set('filter', filters.join(' and '));
}

      const embedUrl =
        `https://app.powerbi.com/reportEmbed?${params.toString()}`;

      this.reportUrl =
        this.sanitizer.bypassSecurityTrustResourceUrl(embedUrl);
    });
  }

  openQuestionForm(): void {
  this.showQuestionForm = true;
  this.successMessage = '';
  this.errorMessage = '';

  if (this.contacts.length === 0) {
    this.loadContacts();
  }

  this.loadFilterOptions();
}

  closeQuestionForm(): void {
    this.showQuestionForm = false;
    this.errorMessage = '';
  }

  loadContacts(): void {
    this.isLoadingContacts = true;
    this.errorMessage = '';

    this.messagingService.getContacts().subscribe({
      next: response => {
        this.contacts = response.contacts ?? [];
        this.isLoadingContacts = false;

        if (this.contacts.length === 0) {
          this.errorMessage =
            'Aucun autre administrateur ou responsable disponible.';
        }
      },
      error: error => {
        console.error('Error loading messaging contacts:', error);
        this.isLoadingContacts = false;
        this.errorMessage =
          'Impossible de charger les contacts. Vérifiez que le serveur fonctionne.';
      }
    });
  }

  sendQuestion(): void {
    this.successMessage = '';
    this.errorMessage = '';

    const trimmedQuestion = this.question.trim();

    if (!this.selectedRecipientId) {
      this.errorMessage = 'Veuillez choisir un destinataire.';
      return;
    }

    if (!trimmedQuestion) {
      this.errorMessage = 'Veuillez écrire votre question.';
      return;
    }

    if (trimmedQuestion.length > 2000) {
      this.errorMessage =
        'Votre question ne doit pas dépasser 2000 caractères.';
      return;
    }

    const dashboardParams = new URLSearchParams();

const period = this.selectedPeriod.trim();

// Only a four-digit year is a supported Power BI period filter.
if (/^\d{4}$/.test(period)) {
  dashboardParams.set('period', period);
}

if (this.selectedCategory) {
  dashboardParams.set('category', this.selectedCategory);
}

if (this.selectedSubcategory) {
  dashboardParams.set('subcategory', this.selectedSubcategory);
}

if (this.selectedCity) {
  dashboardParams.set('city', this.selectedCity);
}

const dashboardUrl = '/ventes' +
  (dashboardParams.toString()
    ? `?${dashboardParams.toString()}`
    : '');

const context: MessageContext = {
  page: 'Analyse des ventes',
  metric: this.selectedMetric,
  ...(period ? { period } : {}),
  filters: {
    ...(this.selectedCategory
      ? { category: this.selectedCategory }
      : {}),
    ...(this.selectedSubcategory
      ? { subcategory: this.selectedSubcategory }
      : {}),
    ...(this.selectedCity
      ? { city: this.selectedCity }
      : {})
  },
  dashboardUrl
};

    this.isSending = true;

    this.messagingService
      .createConversation(this.selectedRecipientId)
      .subscribe({
        next: response => {
          this.messagingService
            .sendMessage(
              response.conversationId,
              trimmedQuestion,
              context
            )
            .subscribe({
              next: () => {
                this.isSending = false;
                this.successMessage =
                  'Votre question a été envoyée dans la messagerie.';

                this.question = '';
                this.selectedPeriod = '';
                this.selectedMetric = 'Chiffre d’affaires';
                this.selectedRecipientId = null;
                this.showQuestionForm = false;
                this.selectedCategory = '';
                this.selectedSubcategory = '';
                this.selectedCity = '';
              },
              error: error => {
                console.error('Error sending contextual message:', error);
                this.isSending = false;
                this.errorMessage =
                  'La question n’a pas pu être envoyée. Réessayez.';
              }
            });
        },
        error: error => {
          console.error('Error creating conversation:', error);
          this.isSending = false;
          this.errorMessage =
            'Impossible de démarrer la conversation. Réessayez.';
        }
      });
    
    
    
    }
loadFilterOptions(): void {
  if (this.filterOptionsLoaded || this.isLoadingFilterOptions) {
    return;
  }

  this.isLoadingFilterOptions = true;

  this.messagingService.getSalesFilterOptions().subscribe({
    next: options => {
      this.categories = options.categories ?? [];
      this.subcategoryOptions = options.subcategories ?? [];
      this.cities = options.cities ?? [];

      this.filterOptionsLoaded = true;
      this.isLoadingFilterOptions = false;
    },
    error: error => {
      console.error('Error loading sales filter options:', error);

      this.isLoadingFilterOptions = false;
      this.errorMessage =
        'Impossible de charger les filtres des ventes.';
    }
  });
}

get availableSubcategories(): string[] {
  if (!this.selectedCategory) {
    return [];
  }

  return [
    ...new Set(
      this.subcategoryOptions
        .filter(item => item.category === this.selectedCategory)
        .map(item => item.subcategory)
        .filter((value): value is string => !!value)
    )
  ].sort((a, b) => a.localeCompare(b, 'fr'));
}

onCategoryChange(): void {
  // A previous subcategory may not belong to the new category.
  this.selectedSubcategory = '';
}
  ngOnDestroy(): void {
    this.userSubscription.unsubscribe();
  }
}
