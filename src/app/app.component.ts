
import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import {
  NavigationEnd,
  Router,
  RouterOutlet
} from '@angular/router';
import { filter } from 'rxjs';

import { SidebarComponent } from './layout/sidebar/sidebar.component';
import { ChatbotComponent } from './layout/chatbot/chatbot.component';
import { AuthService } from './auth/auth.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    CommonModule,
    RouterOutlet,
    SidebarComponent,
    ChatbotComponent
  ],
  templateUrl: './app.component.html',
  styleUrl: './app.component.css'
})
export class AppComponent {
  private router = inject(Router);
  private authService = inject(AuthService);

  isLoginPage = this.isAuthPage(this.router.url);

  constructor() {
    // Restore the logged-in user when the application starts.
    this.authService.loadCurrentUser().subscribe();

    this.router.events
      .pipe(
        filter(event => event instanceof NavigationEnd)
      )
      .subscribe(event => {
        const navigationEvent = event as NavigationEnd;

        this.isLoginPage = this.isAuthPage(
          navigationEvent.urlAfterRedirects
        );
      });
  }

  private isAuthPage(url: string): boolean {
    const path = url.split('?')[0];

    return [
      '/login',
      '/forgot-password',
      '/reset-password'
    ].includes(path);
  }
}
