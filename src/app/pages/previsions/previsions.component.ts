
import { Component, OnDestroy, ViewChild, ElementRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import Chart from 'chart.js/auto';

interface ForecastPoint {
  date: string;
  forecast: number;
}

interface ApiForecastPoint {
  date: string;
  valeur_prevue: number;
}

interface ApiForecastResponse {
  target: string;
  frequency: string;
  horizon: number;
  data_through: string;
  results: ApiForecastPoint[];
  unit?: string;
  revenue_note?: string;
}

interface ForecastResponse {
  target: string;
  frequency: string;
  horizon: number;
  data_through: string;
  forecasts: ForecastPoint[];
  unit?: string;
  revenue_note?: string;
}
interface StoresResponse {
  stores: string[];
}
@Component({
  selector: 'app-previsions',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './previsions.component.html',
  styleUrl: './previsions.component.css'
})
export class PrevisionsComponent implements OnDestroy {
  @ViewChild('forecastCanvas')
  forecastCanvas!: ElementRef<HTMLCanvasElement>;

  target = 'revenue';
  frequency = 'weekly';
  horizon = 8;
  stores: string[] = [];
  selectedStore = '';
  storesLoading = false;
  loading = false;
  error = '';
  result: ForecastResponse | null = null;

  private chart?: Chart;

  constructor(private http: HttpClient) {
  this.loadStores();
}

  loadForecast(): void {
    this.loading = true;
    this.error = '';

    
   this.http.post<ApiForecastResponse>(
   'http://localhost:3000/api/forecast',
  {
    target: this.target,
    frequency: this.frequency,
    horizon: Number(this.horizon),
    magasin: this.selectedStore || null
  },
  { withCredentials: true }
)
.subscribe({
      next: response => {
        // Convert Flask's response into the format used by Angular.
        this.result = {
          target: response.target,
          frequency: response.frequency,
          horizon: response.horizon,
          data_through: response.data_through,
          unit: response.unit,
          revenue_note: response.revenue_note,
          forecasts: (response.results ?? []).map(point => ({
            date: point.date,
            forecast: Number(point.valeur_prevue)
          }))
        };

        this.loading = false;

        if (!this.result.forecasts.length) {
          this.error = 'Aucune prévision reçue du service.';
          return;
        }

        setTimeout(() => this.drawChart(), 0);
      },
      error: err => {
        this.loading = false;
        this.error =
          err.error?.message ||
          'Impossible de récupérer les prévisions. Vérifiez que Flask fonctionne sur le port 5000.';
        console.error('Forecast API error:', err);
      }
    });
  }

loadStores(): void {
  this.storesLoading = true;

  this.http.get<StoresResponse>(
    'http://localhost:3000/api/stores',
    { withCredentials: true }
  ).subscribe({
    next: response => {
      this.stores = response.stores ?? [];

      // Sélectionner automatiquement l'unique magasin disponible.
      if (this.stores.length === 1) {
        this.selectedStore = this.stores[0];
      }

      this.storesLoading = false;
    },
    error: err => {
      this.storesLoading = false;
      console.error('Stores API error:', err);
      this.error = 'Impossible de charger les magasins.';
    }
  });
}


  private drawChart(): void {
    if (!this.forecastCanvas || !this.result) return;

    this.chart?.destroy();

    this.chart = new Chart(this.forecastCanvas.nativeElement, {
      type: 'line',
      data: {
        labels: this.result.forecasts.map(point =>
          new Date(point.date).toLocaleDateString('fr-FR')
        ),
        datasets: [{
          label: this.target === 'quantity'
            ? 'Quantité prévue'
            : 'Chiffre d’affaires prévu',
          data: this.result.forecasts.map(point => point.forecast),
          borderColor: '#3478f6',
          backgroundColor: 'rgba(52, 120, 246, 0.12)',
          fill: true,
          tension: 0.3,
          pointRadius: 4,
          pointHoverRadius: 6
        }]
      },
      options: {
  responsive: true,
  maintainAspectRatio: false,
  plugins: {
    legend: { display: true, position: 'top' },
    tooltip: {
      callbacks: {
        label: context => {
          const value = Number(context.parsed.y);
          const formatted = value.toLocaleString('fr-TN', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
          });

          return this.target === 'revenue'
            ? `${formatted} TND`
            : `${formatted} unités`;
        }
      }
    }
  },
  scales: {
    y: {
      beginAtZero: false,
      ticks: {
        callback: value => {
          const formatted = Number(value).toLocaleString('fr-TN');
          return this.target === 'revenue'
            ? `${formatted} TND`
            : formatted;
        }
      }
    },
    x: { grid: { display: false } }
  }
  
}
    });
  }

  get averageForecast(): number {
    if (!this.result?.forecasts.length) return 0;

    const values = this.result.forecasts.map(point => point.forecast);

    return values.reduce((sum, value) => sum + value, 0) / values.length;
  }

  ngOnDestroy(): void {
    this.chart?.destroy();
  }
}
