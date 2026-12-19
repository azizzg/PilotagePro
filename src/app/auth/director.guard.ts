import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AuthService } from './auth.service';

export const directorGuard: CanActivateFn = async () => {
  const authService = inject(AuthService);
  const router = inject(Router);

  const user = await firstValueFrom(authService.loadCurrentUser());

  if (!user) {
    return router.createUrlTree(['/login']);
  }

  if (user.role !== 'director') {
    return router.createUrlTree(['/']);
  }

  return true;
}; 