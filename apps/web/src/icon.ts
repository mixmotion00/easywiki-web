import { ChangeDetectionStrategy, Component, input } from '@angular/core';

@Component({
  selector: 'ew-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: '<svg aria-hidden="true" focusable="false"><use [attr.href]="\'icons.svg#\' + name()"/></svg>',
  styles: [':host { display: inline-flex; width: 1em; height: 1em; flex: none; } svg { width: 100%; height: 100%; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }'],
})
export class IconComponent {
  readonly name = input.required<string>();
}
