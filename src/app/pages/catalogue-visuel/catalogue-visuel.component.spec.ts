import { ComponentFixture, TestBed } from '@angular/core/testing';

import { CatalogueVisuelComponent } from './catalogue-visuel.component';

describe('CatalogueVisuelComponent', () => {
  let component: CatalogueVisuelComponent;
  let fixture: ComponentFixture<CatalogueVisuelComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CatalogueVisuelComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(CatalogueVisuelComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
