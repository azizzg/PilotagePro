
import { Component, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute } from '@angular/router';
import {
  DomSanitizer,
  SafeResourceUrl
} from '@angular/platform-browser';
import { Subscription, combineLatest } from 'rxjs';
import { AuthService } from '../../auth/auth.service';

@Component({
  selector: 'app-produits',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './produits.component.html',
  styleUrl: './produits.component.css'
})
export class ProduitsComponent implements OnInit, OnDestroy {
  reportUrl: SafeResourceUrl | null = null;

  private subscription?: Subscription;

  private readonly reportId =
    '2b02b9eb-c6d8-4a2a-936b-4cf92f4fe930';

  private readonly tenantId =
    '604f1a96-cbe8-43f8-abbf-f8eaf5d85730';

  private readonly defaultPage = '3d9ebb1eb997a12d0170';
  private readonly detailsPage = 'dea69130e73ed136a8ce';

  constructor(
    private sanitizer: DomSanitizer,
    private route: ActivatedRoute,
    private authService: AuthService
  ) {}

  ngOnInit(): void {
    this.subscription = combineLatest([
      this.route.queryParamMap,
      this.authService.user$
    ]).subscribe(([routeParams, user]) => {

      if (!user) {
        this.reportUrl = null;
        return;
      }

      const requestedPage = routeParams.get('pageName');
      const nomProduit = routeParams.get('nom_produit');

      const pageName = requestedPage === this.detailsPage
        ? this.detailsPage
        : this.defaultPage;

      const params = new URLSearchParams({
        reportId: this.reportId,
        autoAuth: 'true',
        ctid: this.tenantId,
        pageName: pageName,
        navContentPaneEnabled: 'false',
        filterPaneEnabled: 'false'
      });

      // Managers see data for their assigned store only.
      if (user.role === 'manager') {
        const storeId = Number(user.storeId);

        if (
          user.storeId == null ||
          !Number.isInteger(storeId)
        ) {
          this.reportUrl = null;
          return;
        }

        params.append(
          'filter',
          `dw_pfe_x0020_dim_magasin/id eq ${storeId}`
        );
      }

      // Keep the existing product-details filter.
      

if (pageName === this.detailsPage && nomProduit) {
  const escapedName = nomProduit.replace(/'/g, "''");

  params.set(
    'filter',
    `dw_pfe_x0020_dim_produit/nom_produit eq '${escapedName}'`
  );
}



      const embedUrl =
        `https://app.powerbi.com/reportEmbed?${params.toString()}`;

      console.log('User role:', user.role);
      console.log('Store ID:', user.storeId);
      console.log('Power BI page:', pageName);
      console.log('Power BI embed URL:', embedUrl);

      this.reportUrl =
        this.sanitizer.bypassSecurityTrustResourceUrl(embedUrl);
    });
  }

  ngOnDestroy(): void {
    this.subscription?.unsubscribe();
  }
}
