
import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';

export interface Client {
  id: number;
  ID_Client: string;
  Nom_Client: string;
  Email: string | null;
  Ville: string | null;
  Pays: string | null;
}

@Injectable({
  providedIn: 'root'
})
export class ClientsService {
  private http = inject(HttpClient);
  private apiUrl = 'http://localhost:3000/api';

  getClients(): Observable<{ clients: Client[] }> {
  return this.http.get<{ clients: Client[] }>(
    `${this.apiUrl}/clients`,
    { withCredentials: true }
  );
}

  sendEmail(data: {
    email: string;
    subject: string;
    message: string;
  }): Observable<{ success: boolean; message: string }> {
    return this.http.post<{ success: boolean; message: string }>(
      `${this.apiUrl}/contact-client`,
      data
    );
  }
}
