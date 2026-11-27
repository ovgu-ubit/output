import { TestBed } from '@angular/core/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { MatSelectHarness } from '@angular/material/select/testing';
import { By } from '@angular/platform-browser';

import { InstitutionsComponent } from './institutions.component';
import { SharedModule } from 'src/app/shared/shared.module';
import { TableModule } from 'src/app/table/table.module';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { Store } from '@ngrx/store';
import { of } from 'rxjs';
import { ConfigService } from 'src/app/administration/services/config.service';
import { InstituteService } from 'src/app/services/entities/institute.service';
import { AuthorizationService } from 'src/app/security/authorization.service';
import { TableComponent } from 'src/app/table/table-component/table.component';

describe('InstitutionsComponent', () => {
  it('loads dynamic levels and resets pagination when the selected level changes', async () => {
    const indexPage = vi.fn((request, options) => of({
      items: [{ id: 1, label: options.institute_level === 2 ? 'OVGU (direkt)' : 'OVGU' }],
      total: 25, page: request.page, page_size: request.page_size,
    }));
    await TestBed.configureTestingModule({
      imports: [SharedModule, TableModule, NoopAnimationsModule],
      declarations: [InstitutionsComponent],
      providers: [
        provideRouter([]),
        { provide: Store, useValue: { select: () => of(2026), dispatch: vi.fn() } },
        { provide: ConfigService, useValue: { get: () => of({ value: 2026 }) } },
        { provide: AuthorizationService, useValue: { hasRole: () => true } },
        { provide: InstituteService, useValue: { indexPage, getComparisonLevels: () => of([0, 1, 2, 3]) } },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(InstitutionsComponent);
    fixture.detectChanges();
    const table = fixture.debugElement.query(By.directive(TableComponent)).componentInstance as TableComponent<any, any>;
    table.handlePage({ pageIndex: 2, pageSize: 10, length: 25 });
    expect(indexPage).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 }), {});

    const select = await TestbedHarnessEnvironment.loader(fixture).getHarness(MatSelectHarness);
    await select.open();
    await select.clickOptions({ text: 'Ebene 2' });

    expect(indexPage).toHaveBeenLastCalledWith(expect.objectContaining({ page: 0, reporting_year: 2026 }), { institute_level: 2 });
    expect(table.paginator.pageIndex).toBe(0);
    expect(fixture.nativeElement.querySelector('td.mat-column-label').textContent.trim()).toBe('OVGU (direkt)');
  });
});
