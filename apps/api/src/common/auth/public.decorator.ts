import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC = 'invoicely:isPublic';

// Marks a route that answers without login (only the health check so far).
export const Public = (): MethodDecorator & ClassDecorator => SetMetadata(IS_PUBLIC, true);
