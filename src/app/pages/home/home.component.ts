
import { Component, OnDestroy, OnInit } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { Subscription } from 'rxjs';

import { AuthService, AuthUser } from '../../auth/auth.service';

interface HomeStats {
  totalUsers: number;
  totalManagers: number;
  totalStores: number;
  totalProducts: number;
  totalClients: number;
}

interface StoreManagerCard {
  storeId: number;
  storeName: string;
  managerId: number | null;
  managerName: string | null;
}

@Component({
  selector: 'app-home',
  standalone: true,
  imports: [],
  templateUrl: './home.component.html',
  styleUrl: './home.component.css'
})
export class HomeComponent implements OnInit, OnDestroy {
  currentUser: AuthUser | null = null;

  // Admin statistics
  totalUsers: number | null = null;
  totalManagers: number | null = null;
  totalStores: number | null = null;
  totalProducts: number | null = null;
  totalClients: number | null = null;

  statsLoading = false;
  statsError = '';

  // Cinematic store directory
  storeManagers: StoreManagerCard[] = [];
  storeManagersLoading = false;
  storeManagersError = '';

  // Manager's assigned store
  managerStoreName = '';
  storeLoading = false;
  storeError = '';

  private userSubscription?: Subscription;

  constructor(
    private authService: AuthService,
    private http: HttpClient,
    private router: Router
  ) {}

  ngOnInit(): void {
    this.userSubscription = this.authService.user$.subscribe(user => {
      this.currentUser = user;

      if (user?.role === 'admin') {
        this.loadHomeStats();
        this.loadStoreManagers();
      } else {
        this.storeManagers = [];
        this.storeManagersError = '';
        this.storeManagersLoading = false;
      }

      if (user?.role === 'manager' && user.storeId != null) {
        this.loadAssignedStore(user.storeId);
      } else {
        this.managerStoreName = '';
        this.storeError = '';
        this.storeLoading = false;
      }
    });
  }

  // Load the existing admin dashboard statistics
  loadHomeStats(): void {
    this.statsLoading = true;
    this.statsError = '';

    this.http.get<HomeStats>(
      'http://localhost:3000/api/admin/home-stats',
      { withCredentials: true }
    ).subscribe({
      next: (stats) => {
        this.totalUsers = stats.totalUsers;
        this.totalManagers = stats.totalManagers;
        this.totalStores = stats.totalStores;
        this.totalProducts = stats.totalProducts;
        this.totalClients = stats.totalClients;
        this.statsLoading = false;
      },
      error: (error) => {
        console.error('Failed to load home statistics:', error);
        this.statsError = 'Impossible de charger les indicateurs.';
        this.statsLoading = false;
      }
    });
  }

  // Load all stores and their assigned active managers
  loadStoreManagers(): void {
    this.storeManagersLoading = true;
    this.storeManagersError = '';

    this.http.get<{ stores: StoreManagerCard[] }>(
      'http://localhost:3000/api/admin/store-managers',
      { withCredentials: true }
    ).subscribe({
      next: (response) => {
        this.storeManagers = response.stores ?? [];
        this.storeManagersLoading = false;
      },
      error: (error) => {
        console.error('Failed to load store managers:', error);

        this.storeManagersError =
          error?.error?.message ??
          'Impossible de charger les magasins et leurs responsables.';

        this.storeManagersLoading = false;
      }
    });
  }

  // Navigate to the existing store details page
  openStoreDetails(storeName: string): void {
    this.router.navigate(['/details-magasin', storeName]);
  }

  // Preserve the existing manager store lookup
  loadAssignedStore(storeId: number): void {
    this.storeLoading = true;
    this.storeError = '';
    this.managerStoreName = '';

    this.http.get<{ stores: string[] }>(
      'http://localhost:3000/api/stores',
      { withCredentials: true }
    ).subscribe({
      next: (response) => {
        const stores = response.stores;

        if (stores && stores.length > 0) {
          this.managerStoreName = stores[0];
        } else {
          this.storeError = 'Aucun magasin attribué trouvé.';
        }

        this.storeLoading = false;
      },
      error: (error) => {
        console.error('Failed to load assigned store:', error);

        this.storeError =
          error.status === 403
            ? 'Aucun magasin attribué à ce manager.'
            : 'Impossible de charger votre magasin.';

        this.storeLoading = false;
      }
    });
  }

  ngOnDestroy(): void {
    this.userSubscription?.unsubscribe();
  }
}
