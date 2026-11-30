import { IndexPage, InstituteIndexPageRequest } from '@output/interfaces';
import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import {  InstituteIndex  } from '@output/interfaces';
import {  Institute  } from '@output/interfaces';
import { IndexEntityService } from 'src/app/services/entities/service.interface';
import { RuntimeConfigService } from '../runtime-config.service';
@Injectable({
  providedIn: 'root'
})
export class InstituteService implements IndexEntityService<Institute,InstituteIndex> {

  
  constructor(private http: HttpClient, private runtimeConfigService:RuntimeConfigService) { }

  public getAll() {
    return this.http.get<Institute[]>(this.runtimeConfigService.getValue("api") + 'institute', { withCredentials: true });
  }


  public indexPage(request: InstituteIndexPageRequest, options?: Pick<InstituteIndexPageRequest, 'institute_level'>) {
    return this.http.post<IndexPage<InstituteIndex>>(
      this.runtimeConfigService.getValue('api') + 'institute/index-page', { ...request, ...options }, { withCredentials: true },
    );
  }

  public getComparisonLevels() {
    return this.http.get<number[]>(this.runtimeConfigService.getValue('api') + 'institute/comparison-levels', { withCredentials: true });
  }

  public getOne(id:number) {
    return this.http.get<Institute>(this.runtimeConfigService.getValue("api") + 'institute/'+id, { withCredentials: true });
  }

  public add(inst:Institute) {
    return this.http.post<Institute>(this.runtimeConfigService.getValue("api") + 'institute', inst, { withCredentials: true });
  }

  public update(inst:Institute) {
    return this.http.put<Institute>(this.runtimeConfigService.getValue("api") + 'institute', inst, { withCredentials: true });
  }
  
  public delete(ids:number[]) {
    return this.http.delete<Institute[]>(this.runtimeConfigService.getValue("api") + 'institute', { withCredentials: true, body: ids.map(e => ({id:e})) });
  }

  public combine(id1:number, ids:number[], options?: {aliases: string[]}) {
    return this.http.post(this.runtimeConfigService.getValue("api") + 'institute/combine', {id1,ids,aliases: options.aliases}, { withCredentials: true });
  }

  public getSubInstitutes(id:number) {
    return this.http.get<number[]>(this.runtimeConfigService.getValue("api") + 'institute/subs/'+id, { withCredentials: true });
  }
}
