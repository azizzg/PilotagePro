
import { Routes } from '@angular/router';
import { HomeComponent } from './pages/home/home.component';
import { VentesComponent } from './pages/ventes/ventes.component';
import { ClientsComponent } from './pages/clients/clients.component';
import { ProduitsComponent } from './pages/produits/produits.component';
import { MagasinsComponent } from './pages/magasins/magasins.component';
import { LoginComponent } from './pages/login/login.component';
import { authGuard } from './auth/auth.guard';
import { ForgotPasswordComponent } from './pages/forgot-password/forgot-password.component';
import { ResetPasswordComponent } from './pages/reset-password/reset-password.component';
import { PrevisionsComponent } from './pages/previsions/previsions.component';
import { ContactClientsComponent } from './pages/contact-clients/contact-clients.component';
import { CarteMagasinsComponent } from './pages/carte-magasins/carte-magasins.component';
import { DetailsMagasinComponent } from './pages/details-magasin/details-magasin.component';
import { CatalogueVisuelComponent } from './pages/catalogue-visuel/catalogue-visuel.component';
import { adminGuard } from './auth/admin.guard';
import { directorGuard } from './auth/director.guard';
export const routes: Routes = [
  
  { path: 'login', component: LoginComponent },
{
  path: 'contact-clients',
  component: ContactClientsComponent,
  canActivate: [authGuard]
},
{
  path: 'carte-magasins',
  component: CarteMagasinsComponent
},
{
  path: 'details-magasin/:nom',
  component: DetailsMagasinComponent
},
  { path: '', component: HomeComponent, canActivate: [authGuard] },
  { path: 'ventes', component: VentesComponent, canActivate: [authGuard] },
  { path: 'clients', component: ClientsComponent, canActivate: [authGuard] },
  { path: 'produits', component: ProduitsComponent, canActivate: [authGuard] },
  { path: 'catalogue-visuel', component: CatalogueVisuelComponent, canActivate: [authGuard] },
  { path: 'magasins', component: MagasinsComponent, canActivate: [authGuard] },
  { path: 'previsions', component: PrevisionsComponent, canActivate: [authGuard] },
{ path: 'forgot-password', component: ForgotPasswordComponent },
{ path: 'reset-password', component: ResetPasswordComponent },
{
  path: 'admin/managers',
  canActivate: [authGuard, adminGuard],
  loadComponent: () =>
    import('./pages/admin-managers/admin-managers.component')
      .then(m => m.AdminManagersComponent)
},

{
  path: 'admin/product-opportunities',
  canActivate: [authGuard, directorGuard],
  loadComponent: () =>
    import('./pages/admin-product-opportunities/admin-product-opportunities.component')
      .then(m => m.AdminProductOpportunitiesComponent)
},

{
  path: 'messagerie',
  canActivate: [authGuard],
  loadComponent: () =>
    import('./pages/messagerie/messagerie.component')
      .then(m => m.MessagerieComponent)
},

{
  path: 'admin/activity-logs',
  canActivate: [authGuard, adminGuard],
  loadComponent: () =>
    import('./pages/admin-activity-logs/admin-activity-logs.component')
      .then(m => m.AdminActivityLogsComponent)
},

  { path: '**', redirectTo: '' }
];
