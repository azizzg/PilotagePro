
import { Component, OnInit, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';

interface Produit {
  id: string;
  nom: string;
  categorie: string;
  marque: string;
  prix: number;
  devise?: string;
  prixOrigine?: number | null;
  tauxChange?: number | null;
  tauxSource?: string | null;
  tauxMaj?: string | null;
  quantiteVendue: number;
  chiffreAffaires: number;
  performance: 'Performant' | 'Moyen' | 'Faible';
  image: string;
  description: string;
}

@Component({
  selector: 'app-catalogue-visuel',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './catalogue-visuel.component.html',
  styleUrl: './catalogue-visuel.component.css'
})
export class CatalogueVisuelComponent implements OnInit {
  normaliserTexte(texte: string | null | undefined): string {
  return (texte ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

  constructor(
  private router: Router,
  private http: HttpClient,
  private cdr: ChangeDetectorRef
  
) {}

  chargement = true;
  erreur = '';

  recherche = '';
  categorieSelectionnee = 'Toutes';
  performanceSelectionnee = 'Toutes';
  produitSelectionne: Produit | null = null;

  // Les vrais produits seront chargés depuis l'API Flask.
  produits: Produit[] = [];

  // Catégories affichées sur la page Catalogue visuel.
  
categories = [
  {
    nom: 'Informatique',
    description: 'Écrans, PC et claviers',
    icone: '💻',
    couleur: 'blue'
  },
  {
    nom: 'Électronique',
    description: 'Tablettes et téléphones',
    icone: '📱',
    couleur: 'purple'
  },
  {
    nom: 'Maison',
    description: 'Meubles et vaisselle',
    icone: '🏠',
    couleur: 'orange'
  },
  {
    nom: 'Jeux',
    description: 'Jouets et divertissement',
    icone: '🎮',
    couleur: 'pink'
  },
  {
    nom: 'Accessoires',
    description: 'Sacs et accessoires',
    icone: '🎧',
    couleur: 'green'
  }
];

  ngOnInit(): void {
    this.chargerProduits();
  }

  
chargerProduits(): void {
  this.chargement = true;
  this.erreur = '';

  this.http.get<Produit[]>(
  'http://localhost:3000/api/catalogue-produits',
  { withCredentials: true }
)
    .subscribe({
      next: (data) => {
        console.log('API response:', data);

        console.table(data.map(p => ({
          id: p.id,
          nom: p.nom,
          categorie: p.categorie,
          prix: p.prix,
          quantiteVendue: p.quantiteVendue,
          chiffreAffaires: p.chiffreAffaires,
          image: p.image
        })));

        this.produits = data;
        this.chargement = false;
      },
      error: (error) => {
        console.error('Erreur chargement catalogue :', error);

        this.erreur =
          'Impossible de charger les produits. Vérifiez que Flask est démarré et que l’API est accessible.';

        this.chargement = false;
      }
    });
}


  get produitsFiltres(): Produit[] {
  const recherche = this.normaliserTexte(this.recherche);
  const categorie = this.normaliserTexte(
    this.categorieSelectionnee
  );
  const performance = this.normaliserTexte(
    this.performanceSelectionnee
  );

  return this.produits.filter(produit => {
    const correspondRecherche =
      !recherche ||
      this.normaliserTexte(produit.nom).includes(recherche) ||
      this.normaliserTexte(produit.categorie).includes(recherche) ||
      this.normaliserTexte(produit.marque).includes(recherche);

    const correspondCategorie =
      categorie === 'toutes' ||
      this.normaliserTexte(produit.categorie) === categorie;

    const correspondPerformance =
      performance === 'toutes' ||
      this.normaliserTexte(produit.performance) === performance;

    return correspondRecherche &&
      correspondCategorie &&
      correspondPerformance;
  });
}

  get nombreCategories(): number {
    return this.categories.filter(categorie =>
      this.produits.some(
        produit => produit.categorie === categorie.nom
      )
    ).length;
  }

  get nombrePerformants(): number {
    return this.produits.filter(
      produit => produit.performance === 'Performant'
    ).length;
  }

  getNombreProduits(categorie: string): number {
    return this.produits.filter(
      produit => produit.categorie === categorie
    ).length;
  }

  choisirCategorie(categorie: string): void {
    this.categorieSelectionnee = categorie;
  }

  afficherTousLesProduits(): void {
    this.categorieSelectionnee = 'Toutes';
    this.performanceSelectionnee = 'Toutes';
    this.recherche = '';
  }

  ouvrirProduit(produit: Produit): void {
    this.produitSelectionne = produit;
  }

  fermerDetails(): void {
    this.produitSelectionne = null;
  }

  ouvrirAnalyse(): void {
  const produit = this.produitSelectionne;

  console.log('Produit sélectionné :', produit);
  console.log('Nom envoyé à Power BI :', produit?.nom);

  if (!produit) {
    return;
  }

  this.fermerDetails();

  this.router.navigate(['/produits'], {
    queryParams: {
      pageName: 'dea69130e73ed136a8ce',
      nom_produit: produit.nom
    }
  });
}


  imageIndisponible(event: Event): void {
    const image = event.target as HTMLImageElement;
    image.style.display = 'none';
  }
}
