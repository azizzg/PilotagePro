
import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { BehaviorSubject, Observable, catchError, map, of, tap } from 'rxjs';


export interface AuthUser {
  id: number;
  fullName: string;
  email: string;
  role: 'admin' | 'user' | 'manager' | 'director';
  storeId: number | null;
}


interface AuthResponse {
  user: AuthUser;
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private http = inject(HttpClient);
  private apiUrl = 'http://localhost:3000/api/auth';

  private userSubject = new BehaviorSubject<AuthUser | null>(null);
  user$ = this.userSubject.asObservable();

  get currentUser(): AuthUser | null {
    return this.userSubject.value;
  }

  login(email: string, password: string): Observable<AuthUser> {
    return this.http.post<AuthResponse>(
      `${this.apiUrl}/login`,
      { email, password },
      { withCredentials: true }
    ).pipe(
      tap(response => this.userSubject.next(response.user)),
      map(response => response.user)
    );
  }

  register(fullName: string, email: string, password: string): Observable<AuthUser> {
    return this.http.post<AuthResponse>(
      `${this.apiUrl}/register`,
      { fullName, email, password },
      { withCredentials: true }
    ).pipe(
      tap(response => this.userSubject.next(response.user)),
      map(response => response.user)
    );
  }

  loadCurrentUser(): Observable<AuthUser | null> {
    return this.http.get<AuthResponse>(
      `${this.apiUrl}/me`,
      { withCredentials: true }
    ).pipe(
      map(response => response.user),
      tap(user => this.userSubject.next(user)),
      catchError(() => {
        this.userSubject.next(null);
        return of(null);
      })
    );
  }

  logout(): Observable<{ message: string }> {
    return this.http.post<{ message: string }>(
      `${this.apiUrl}/logout`,
      {},
      { withCredentials: true }
    ).pipe(
      tap(() => this.userSubject.next(null))
    );
  }
}
