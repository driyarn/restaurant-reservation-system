import {copyFile,mkdir} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';

const files={
 'node_modules/bootstrap/dist/css/bootstrap.min.css':'public/vendor/bootstrap/bootstrap.min.css',
 'node_modules/bootstrap/dist/js/bootstrap.bundle.min.js':'public/vendor/bootstrap/bootstrap.bundle.min.js',
 'node_modules/@supabase/supabase-js/dist/umd/supabase.js':'public/vendor/supabase.js'
};
for(const [source,destination]of Object.entries(files)){
 await mkdir(dirname(resolve(destination)),{recursive:true});
 await copyFile(source,destination);
}
console.log('Prepared pinned local vendor assets for Vercel CDN.');
