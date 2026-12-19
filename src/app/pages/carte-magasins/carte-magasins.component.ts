
import { AfterViewInit, Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import * as L from 'leaflet';

interface Magasin {
  nom: string;
  ville: string;
  responsable: string;
  dateOuverture: string;
  lat: number;
  lng: number;
}

@Component({
  selector: 'app-carte-magasins',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './carte-magasins.component.html',
  styleUrl: './carte-magasins.component.css'
})
export class CarteMagasinsComponent implements AfterViewInit {
  private map!: L.Map;
  magasinSelectionne: Magasin | null = null;

  magasins: Magasin[] = [
    { nom: 'Mobilia', ville: 'Bordeaux', responsable: 'Joseph Barre', dateOuverture: '18/02/2021', lat: 44.8378, lng: -0.5792 },
    { nom: 'SuperPrix', ville: 'Bordeaux', responsable: 'Caroline Morin', dateOuverture: '29/04/2017', lat: 44.8500, lng: -0.5650 },
    { nom: 'Univers Maison', ville: 'Lille', responsable: 'Alexandrie de la Auger', dateOuverture: '02/12/2021', lat: 50.6292, lng: 3.0573 },
    { nom: 'ElectroCity', ville: 'Lyon', responsable: 'Benjamin Carpentier', dateOuverture: '27/10/2014', lat: 45.7640, lng: 4.8357 },
    { nom: 'SportZone', ville: 'Lyon', responsable: 'Adrien-Édouard Rocher', dateOuverture: '20/01/2018', lat: 45.7500, lng: 4.8500 },
    { nom: 'TechStore', ville: 'Lyon', responsable: 'Alexandre Traore', dateOuverture: '17/07/2015', lat: 45.7800, lng: 4.8200 },
    { nom: 'Maison Plus', ville: 'Nice', responsable: 'Frédéric Joly-Gallet', dateOuverture: '09/08/2012', lat: 43.7102, lng: 7.2620 },
    { nom: 'Côté Déco', ville: 'Paris', responsable: 'Paulette Vasseur-Pons', dateOuverture: '20/11/2020', lat: 48.8566, lng: 2.3522 },
    { nom: 'Le Marché', ville: 'Toulouse', responsable: 'Laurence Meyer', dateOuverture: '11/07/2014', lat: 43.6047, lng: 1.4442 },
    { nom: 'Mode Avenue', ville: 'Toulouse', responsable: 'Aurore Maury-Briand', dateOuverture: '28/05/2011', lat: 43.6150, lng: 1.4600 }
  ];

  constructor(private router: Router) {}

  ngAfterViewInit(): void {
    // Classic Leaflet red location marker
    const iconeMagasin = L.icon({
      iconUrl: '/leaflet/marker-icon.png',
      iconRetinaUrl: '/leaflet/marker-icon-2x.png',
      shadowUrl: '/leaflet/marker-shadow.png',
      iconSize: [25, 41],
      iconAnchor: [12, 41],
      popupAnchor: [1, -34],
      tooltipAnchor: [16, -28],
      shadowSize: [41, 41]
    });

    this.map = L.map('carte-magasins').setView([46.6, 2.4], 5.5);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors'
    }).addTo(this.map);

    this.magasins.forEach((magasin) => {
      L.marker([magasin.lat, magasin.lng], {
        icon: iconeMagasin
      })
        .addTo(this.map)
        .bindTooltip(magasin.nom)
        .on('click', () => {
          this.magasinSelectionne = magasin;
        });
    });

    // Correct map sizing after initialization
    setTimeout(() => {
      this.map.invalidateSize();
    }, 100);
  }

  voirDetails(): void {
    if (this.magasinSelectionne) {
      this.router.navigate([
        '/details-magasin',
        this.magasinSelectionne.nom
      ]);
    }
  }
}
