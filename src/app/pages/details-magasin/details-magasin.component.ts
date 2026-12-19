
import { Component, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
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
  StoreManager
} from '../../services/messaging.service';

@Component({
  selector: 'app-details-magasin',
  standalone: true,
  imports: [CommonModule, RouterLink, FormsModule],
  templateUrl: './details-magasin.component.html',
  styleUrl: './details-magasin.component.css'
})
export class DetailsMagasinComponent implements OnDestroy {
  magasin = '';
  reportUrl: SafeResourceUrl;

  canAskQuestion = false;
  showQuestionForm = false;

  manager: StoreManager | null = null;
  question = '';

  isLoadingManager = false;
  isSending = false;

  successMessage = '';
  errorMessage = '';

  private userSubscription: Subscription;

  constructor(
    route: ActivatedRoute,
    sanitizer: DomSanitizer,
    private authService: AuthService,
    private messagingService: MessagingService,
    private router: Router
  ) {
    this.magasin = route.snapshot.paramMap.get('nom') || '';

    this.userSubscription = this.authService.user$.subscribe(user => {
      this.canAskQuestion = !!user && user.role === 'admin';
    });

    // Preserve the existing Power BI report configuration.
    const tableName = 'dw_pfe_x0020_dim_magasin';
    const columnName = 'Nom_Magasin';

    const filter =
      `${tableName}/${columnName} eq '${this.magasin.replace(/'/g, "''")}'`;

    const params = new URLSearchParams({
      reportId: '2b02b9eb-c6d8-4a2a-936b-4cf92f4fe930',
      autoAuth: 'true',
      ctid: '604f1a96-cbe8-43f8-abbf-f8eaf5d85730',
      pageName: 'e27c3c03acc8f2bf026e',
      filter,
      navContentPaneEnabled: 'false',
      filterPaneEnabled: 'false'
    });

    const embedUrl =
      'https://app.powerbi.com/reportEmbed?' + params.toString();

    this.reportUrl =
      sanitizer.bypassSecurityTrustResourceUrl(embedUrl);
  }

  openQuestionForm(): void {
    this.showQuestionForm = true;
    this.successMessage = '';
    this.errorMessage = '';
    this.question = '';

    if (this.manager || this.isLoadingManager) {
      return;
    }

    this.isLoadingManager = true;

    this.messagingService.getStoreManager(this.magasin).subscribe({
      next: response => {
        this.manager = response.manager;
        this.isLoadingManager = false;
      },
      error: error => {
        console.error('Error loading store manager:', error);
        this.isLoadingManager = false;
        this.errorMessage =
          error?.error?.message ||
          'Impossible de charger le responsable du magasin.';
      }
    });
  }

  closeQuestionForm(): void {
    this.showQuestionForm = false;
    this.errorMessage = '';
  }

  sendQuestion(): void {
    this.successMessage = '';
    this.errorMessage = '';

    const trimmedQuestion = this.question.trim();

    if (!this.manager) {
      this.errorMessage =
        'Aucun responsable disponible pour ce magasin.';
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

    const context: MessageContext = {
      page: 'Détails magasin',
      metric: 'Question concernant un magasin',
      filters: {
        storeName: this.magasin
      },
      dashboardUrl: this.router.url
    };

    this.isSending = true;

    this.messagingService
      .createConversation(this.manager.id)
      .subscribe({
        next: response => {
          this.messagingService.sendMessage(
            response.conversationId,
            trimmedQuestion,
            context
          ).subscribe({
            next: () => {
              this.isSending = false;
              this.successMessage =
                'Votre question a été envoyée au responsable du magasin.';

              this.question = '';
              this.showQuestionForm = false;
            },
            error: error => {
              console.error('Error sending store question:', error);
              this.isSending = false;
              this.errorMessage =
                'La question n’a pas pu être envoyée. Réessayez.';
            }
          });
        },
        error: error => {
          console.error('Error creating store conversation:', error);
          this.isSending = false;
          this.errorMessage =
            'Impossible de démarrer la conversation. Réessayez.';
        }
      });
  }

  ngOnDestroy(): void {
    this.userSubscription.unsubscribe();
  }
}
