import { hydrateRoot } from 'react-dom/client'
import { App } from './routes'
import './base.css'
import './landing/landing.css'
import './landing/journey.css'
import './site/site.css'
import './site/product.css'
import './docs/docs.css'

const root = document.getElementById('root')!
hydrateRoot(root, <App path={root.dataset.page!} />)
