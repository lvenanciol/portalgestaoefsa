import React, { useState, useMemo } from 'react'
import {
  ChevronDown,
  MoreHorizontal,
  Pencil,
  Trash2,
  PlusCircle,
  AlertTriangle,
  Inbox,
  Check,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { extrairNomeSemTag, obterIniciaisResponsavel } from '@/lib/responsavel-utils'
import { GridConfiguravel, type ColunaGrid } from '@/components/common/GridConfiguravel'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu'
__CORPO__
