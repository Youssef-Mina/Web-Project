import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HourBars, HourCount } from './hour-bars';

const hours = (counts: Record<number, number>): HourCount[] =>
  Array.from({ length: 24 }, (_, hour) => ({ hour, orders: counts[hour] ?? 0 }));

@Component({ imports: [HourBars], template: '<app-hour-bars [hours]="hours" [nowHour]="now" />' })
class Host {
  hours = hours({ 9: 4, 10: 8, 13: 2 });
  now = 12;
}

describe('HourBars', () => {
  it('shows opening hour to now, marks the current hour and names every bar', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const items = Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('li'));
    // 8:00 (opening) .. 13:00 (last order is after "now")
    expect(items.map((li) => li.querySelector('.hour')!.textContent)).toEqual(['8', '9', '10', '11', '12', '13']);
    expect(items[4].classList).toContain('now');
    expect(items[2].getAttribute('aria-label')).toBe('10:00, 8 orders');
    expect(items[5].getAttribute('aria-label')).toBe('13:00, 2 orders');
    expect(items[0].getAttribute('aria-label')).toBe('08:00, 0 orders');
  });

  it('starts earlier than 8:00 when orders came earlier', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.hours = hours({ 6: 1 });
    fixture.componentInstance.now = 8;
    fixture.detectChanges();
    const first = fixture.nativeElement.querySelector('li .hour').textContent;
    expect(first).toBe('6');
  });
});
