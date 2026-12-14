import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { z } from 'zod';
import { IconComponent } from '../icon';

export const calloutSchema = z.strictObject({
  title: z.string().trim().min(1).max(100),
  text: z.string().trim().min(1).max(1500),
});

@Component({
  selector: 'ew-callout',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <aside class="visual-callout">
      <span class="callout-icon"><ew-icon name="book"/></span>
      <div><strong>{{ data().title }}</strong><p>{{ data().text }}</p></div>
    </aside>
  `,
})
export class CalloutComponent {
  readonly data = input.required<z.infer<typeof calloutSchema>>();
}
