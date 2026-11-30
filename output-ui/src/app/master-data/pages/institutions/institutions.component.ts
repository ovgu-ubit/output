import { Component, ChangeDetectionStrategy } from '@angular/core';
import { catchError, of } from 'rxjs';
import { TableButton, TableHeader, TableParent } from 'src/app/table/table.interface';
import { InstituteService } from 'src/app/services/entities/institute.service';
import { InstituteIndex, InstituteIndexPageRequest } from '@output/interfaces';
import { InstituteFormComponent } from '../../../form/institute-form/institute-form.component';

@Component({
    selector: 'app-institutions',
    templateUrl: './institutions.component.html',
    styleUrls: ['./institutions.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class InstitutionsComponent implements TableParent<InstituteIndex> {
  buttons: TableButton[] = [
  ];

  formComponent = InstituteFormComponent;

  headers: TableHeader[] = [
    { colName: 'id', colTitle: 'ID', type: 'number' },
    { colName: 'label', colTitle: 'Bezeichnung' },
    { colName: 'short_label', colTitle: 'Kurzbezeichnung' },
    { colName: 'opus_id', colTitle: 'OPUS-ID' },
    { colName: 'sub_inst_count', colTitle: 'Untergeordnete Institute gesamt', type: 'number', filterable: false },
    { colName: 'author_count', colTitle: 'Anzahl Personen', type: 'number', filterable: false },
    { colName: 'author_count_total', colTitle: 'Anzahl Personen gesamt', type: 'number', filterable: false },
    { colName: 'pub_count', colTitle: 'Anzahl Publikationen', type: 'pubs' },
    { colName: 'pub_count_corr', colTitle: 'Anzahl Publikationen (corr.)', type: 'pubs' },
    { colName: 'net_costs', colTitle: 'Kosten (brutto)', type: 'euro' },
  ];

  readonly comparisonLevels$ = this.instService.getComparisonLevels().pipe(catchError(() => of([])));
  indexOptions: Pick<InstituteIndexPageRequest, 'institute_level'> = {};

  constructor(public instService: InstituteService) { }

  setInstituteLevel(level: number): void {
    this.indexOptions = level === -1 ? {} : { institute_level: level };
  }

  publicationFilterScope(row: InstituteIndex) {
    return row.comparison_scope;
  }

  getName() {
    return 'Institute';
  }

  getLink() {
    return '/master-data/institutions'
  }

  getLabel() {
    return '/Stammdaten/Institute'
  }
}
