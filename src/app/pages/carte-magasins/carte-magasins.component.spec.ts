import { ComponentFixture, TestBed } from '@angular/core/testing';

import { CarteMagasinsComponent } from './carte-magasins.component';

describe('CarteMagasinsComponent', () => {
  let component: CarteMagasinsComponent;
  let fixture: ComponentFixture<CarteMagasinsComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CarteMagasinsComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(CarteMagasinsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
