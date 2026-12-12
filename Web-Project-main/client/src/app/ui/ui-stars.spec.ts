import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { UiStars, filledStars, starsLabel } from './ui-stars';

@Component({ imports: [UiStars], template: '<ui-stars [value]="value" />' })
class Host {
  value = 4;
}

describe('ui-stars', () => {
  it('words the value for screen readers', () => {
    expect(starsLabel(4)).toBe('4 out of 5 stars');
    expect(starsLabel(1)).toBe('1 out of 5 star');
    expect(starsLabel(4.3)).toBe('4.3 out of 5 stars');
  });

  it('fills whole stars, kept between 0 and 5', () => {
    expect([filledStars(4.3), filledStars(4.5), filledStars(0), filledStars(9)]).toEqual([4, 5, 0, 5]);
  });

  it('draws 5 hidden stars under one labelled image', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const stars = fixture.nativeElement.querySelector('ui-stars') as HTMLElement;
    expect(stars.getAttribute('role')).toBe('img');
    expect(stars.getAttribute('aria-label')).toBe('4 out of 5 stars');
    const svgs = [...stars.querySelectorAll('svg')];
    expect(svgs.length).toBe(5);
    expect(svgs.every((s) => s.getAttribute('aria-hidden') === 'true')).toBe(true);
    expect(svgs.map((s) => s.classList.contains('on'))).toEqual([true, true, true, true, false]);
  });
});
