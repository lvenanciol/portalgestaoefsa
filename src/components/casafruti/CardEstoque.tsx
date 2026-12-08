import { useEffect, useMemo, useState } from 'react'
import {
  Loader2,
  AlertTriangle,
  X,
  Maximize2,
  Minimize2,
  CalendarDays,
  PackageX,
  PackageMinus,
  PackagePlus,
  PackageCheck,
  Boxes,
} from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { cn } from '@/lib/utils'
import { NuvemCarregando } from '@/components/casafruti/NuvemCarregando'
import { GridConfiguravel, type ColunaGrid } from '@/components/common/GridConfiguravel'

// @@X2@@
