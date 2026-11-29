import { Component, OnInit, inject, input } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { CartService } from './cart.service';
import { EgpPipe } from './egp.pipe';

@Component({
  selector: 'app-cart-page',
  imports: [EgpPipe, RouterLink],
  templateUrl: './cart-page.html',
  styleUrl: './cart-page.css',
})
export class CartPage implements OnInit {
  readonly qrToken = input.required<string>();

  protected readonly cart = inject(CartService);
  private readonly title = inject(Title);

  ngOnInit(): void {
    this.cart.open(this.qrToken());
    this.title.setTitle('Your cart');
  }

  protected onNoteInput(event: Event): void {
    this.cart.setOrderNote((event.target as HTMLTextAreaElement).value);
  }
}
