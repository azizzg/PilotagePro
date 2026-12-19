
import { Component, OnDestroy, inject } from '@angular/core';
import {
  DomSanitizer,
  SafeResourceUrl
} from '@angular/platform-browser';
import { Subscription } from 'rxjs';
import { AuthService } from '../../auth/auth.service';
import { CommonModule } from '@angular/common';
@Component({
  selector: 'app-clients',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './clients.component.html',
  styleUrl: './clients.component.css'
})
export class ClientsComponent implements OnDestroy {
  reportUrl: SafeResourceUrl | null = null;

  private authService = inject(AuthService);
  private sanitizer = inject(DomSanitizer);
  private userSubscription: Subscription;

  constructor() {
    this.userSubscription = this.authService.user$.subscribe(user => {
      if (!user) {
        this.reportUrl = null;
        return;
      }

      const params = new URLSearchParams({
        reportId: '2b02b9eb-c6d8-4a2a-936b-4cf92f4fe930',
        autoAuth: 'true',
        ctid: '604f1a96-cbe8-43f8-abbf-f8eaf5d85730',
        pageName: '93f5379a1bc856e82c50',
        navContentPaneEnabled: 'false',
        filterPaneEnabled: 'false'
      });

      if (user.role === 'manager') {
        if (
          user.storeId == null ||
          !Number.isInteger(Number(user.storeId))
        ) {
          this.reportUrl = null;
          return;
        }

        params.set(
          'filter',
          `dw_pfe_x0020_dim_magasin/id eq ${Number(user.storeId)}`
        );
      }

      const embedUrl =
        `https://app.powerbi.com/reportEmbed?${params.toString()}`;

      this.reportUrl =
        this.sanitizer.bypassSecurityTrustResourceUrl(embedUrl);
    });
  }

  ngOnDestroy(): void {
    this.userSubscription.unsubscribe();
  }
}
