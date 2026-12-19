import { ComponentFixture, TestBed } from '@angular/core/testing';

import { AdminProductOpportunitiesComponent } from './admin-product-opportunities.component';

describe('AdminProductOpportunitiesComponent', () => {
  let component: AdminProductOpportunitiesComponent;
  let fixture: ComponentFixture<AdminProductOpportunitiesComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AdminProductOpportunitiesComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(AdminProductOpportunitiesComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
