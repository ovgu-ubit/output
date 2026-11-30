import { ReportingYearIndexPageRequestDto, IndexPageDto } from '../common/dto/index-page.dto';
import { Body, Controller, Delete, Get, Post, Put, Query, Param, UseGuards, Req } from "@nestjs/common";
import { ApiBody, ApiPropertyOptional, ApiResponse, ApiTags } from "@nestjs/swagger";
import { IsInt, Min, ValidateIf } from 'class-validator';
import { Request } from "express";
import { InstituteService } from "./institute.service";
import { InstituteIndex, InstituteIndexPageRequest } from '@output/interfaces';
import { Institute } from "./Institute.entity";
import { AccessGuard } from "../authorization/access.guard";
import { Permissions } from "../authorization/permission.decorator";
import { assertCreateRequestHasNoId } from "../common/entity-id";

class InstituteIndexPageRequestDto extends ReportingYearIndexPageRequestDto implements InstituteIndexPageRequest {
    @ApiPropertyOptional({ minimum: 0, description: 'Comparison level measured from the root (level 0).' })
    @ValidateIf((_, value) => value !== undefined) @IsInt() @Min(0)
    institute_level?: number;
}

@Controller("institute")
@ApiTags("institute")
export class InstituteController {

    constructor(private instService: InstituteService) { }

    @Post('index-page')
    @UseGuards(AccessGuard)
    @ApiResponse({ status: 201, type: IndexPageDto, description: 'Filtered, sorted index page. The reporting year scopes aggregate values.' })
    indexPage(@Body() body: InstituteIndexPageRequestDto, @Req() request: Request) {
        return this.instService.indexPage(body, !!request?.['user']?.['read']);
    }

    @Get()
    @UseGuards(AccessGuard)
    @ApiResponse({
        type: Institute,
        isArray: true
    })
    async all(): Promise<Institute[]> {
        return await this.instService.get();
    }

    @Get("index")
    @UseGuards(AccessGuard)
    async index(@Query('reporting_year') reporting_year: number, @Req() request: Request): Promise<InstituteIndex[]> {
        return await this.instService.index(reporting_year, request['user'] ? request['user']['read'] : false);
    }

    @Get('comparison-levels')
    @UseGuards(AccessGuard)
    @ApiResponse({ status: 200, type: Number, isArray: true })
    comparisonLevels() {
        return this.instService.comparisonLevels();
    }

    @Get('/:id')
    @UseGuards(AccessGuard)
    @ApiResponse({
        type: Institute
    })
    async one(@Param('id') id: number, @Req() request: Request): Promise<Institute> {
        return this.instService.oneOrFail(id, request['user']? request['user']['write'] : false, request['user']?.['username']);
    }

    @Post()
    @UseGuards(AccessGuard)
    @Permissions([{ role: 'writer', app: 'output' }, { role: 'admin', app: 'output' }])
    @ApiBody({
        description: '<p>JSON Request:</p>',
        schema: {
            example: {
                label: 'Label'
            }
        }
    })
    async save(@Body() body: Institute, @Req() request: Request) {
        assertCreateRequestHasNoId(body);
        return this.instService.save([body], request['user']?.['username'])
    }

    @Put()
    @UseGuards(AccessGuard)
    @Permissions([{ role: 'writer', app: 'output' }, { role: 'admin', app: 'output' }])
    @ApiBody({
        description: '<p>JSON Request:</p>',
        schema: {
            example: {
                label: 'Label'
            }
        }
    })
    async update(@Body() body: Institute, @Req() request: Request) {
        return this.instService.save([body], request['user']?.['username'])
    }

    @Delete()
    @UseGuards(AccessGuard)
    @Permissions([{ role: 'writer', app: 'output' }, { role: 'admin', app: 'output' }])
    async remove(@Body() body: Institute[]) {
        return this.instService.delete(body);
    }

    @Post('combine')
    @UseGuards(AccessGuard)
    @Permissions([{ role: 'writer', app: 'output' }, { role: 'admin', app: 'output' }])
    @ApiBody({
        schema: {
            example: {
                id1: 4,
                id2: 6
            }
        }
    })
    async combine(@Body('id1') id1: number, @Body('ids') ids: number[], @Body('aliases') aliases?:string[], @Req() request?: Request) {
        return this.instService.combine(id1, ids, aliases, request?.['user']?.['username']);
    }

    @Get('subs/:id')
    @UseGuards(AccessGuard)
    @ApiResponse({
        type: Number,
        isArray: true
    })
    async subs(@Param('id') id: number) {
        return (await this.instService.findSubInstitutesFlat(id)).map(e => e.id);
    }
}
