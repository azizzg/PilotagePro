
import { Component, inject, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { Subject, interval, of } from 'rxjs';
import { catchError, startWith, switchMap, takeUntil } from 'rxjs/operators';
import { AuthService } from '../../auth/auth.service';
import { MessagingService } from '../../services/messaging.service';

@Component({
  selector: 'app-sidebar',
  standalone: true,
  imports: [CommonModule, RouterLink, RouterLinkActive],
  templateUrl: './sidebar.component.html',
  styleUrl: './sidebar.component.css'
})
export class SidebarComponent implements OnInit, OnDestroy {
  auth = inject(AuthService);
  router = inject(Router);
  private messaging = inject(MessagingService);
  private destroy$ = new Subject<void>();

  unreadMessageCount = 0;

  ngOnInit(): void {
    const role = this.auth.currentUser?.role;

    if (role !== 'admin' && role !== 'manager' ) {
      return;
    }

    interval(30000)
      .pipe(
        startWith(0),
        switchMap(() =>
          this.messaging.getConversations().pipe(
            catchError(() => of({ conversations: [] }))
          )
        ),
        takeUntil(this.destroy$)
      )
      .subscribe(response => {
        this.unreadMessageCount = response.conversations.reduce(
          (total, conversation) =>
            total + Number(conversation.unread_count || 0),
          0
        );
      });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  logout(): void {
    this.auth.logout().subscribe({
      next: () => this.router.navigateByUrl('/login'),
      error: error => {
        console.error('Logout failed:', error);
      }
    });
  }
}
