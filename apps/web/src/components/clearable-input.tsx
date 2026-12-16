import { XIcon } from 'lucide-react'
import type { ComponentProps } from 'react'
import { useTranslation } from 'react-i18next'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

interface ClearableInputProps extends Omit<ComponentProps<'input'>, 'value' | 'onChange'> {
  value: string
  onValueChange: (value: string) => void
  /** 点击清空按钮后的额外回调，用于重置已生效的筛选项。 */
  onClear?: () => void
}

/** 带清空按钮的输入框：有内容时在右侧显示 X，点击后清空输入并触发 onClear。 */
export function ClearableInput({
  value,
  onValueChange,
  onClear,
  className,
  ...props
}: ClearableInputProps) {
  const { t } = useTranslation()

  return (
    <div className="relative">
      <Input
        {...props}
        value={value}
        className={cn('pr-8', className)}
        onChange={(event) => onValueChange(event.target.value)}
      />
      {value ? (
        <button
          type="button"
          aria-label={t('common.clear')}
          className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground transition-colors hover:text-foreground"
          onClick={() => {
            onValueChange('')
            onClear?.()
          }}
        >
          <XIcon className="size-4" />
        </button>
      ) : null}
    </div>
  )
}
